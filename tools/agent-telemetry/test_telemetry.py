#!/usr/bin/env python3
"""Unit tests for the passive Cursor agent telemetry collector and summarizer."""

from __future__ import annotations

import concurrent.futures
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TELEMETRY_DIR = Path(__file__).resolve().parent
COLLECT_SCRIPT = TELEMETRY_DIR / "collect.py"
SUMMARIZE_SCRIPT = TELEMETRY_DIR / "summarize.py"
SYNPRIVX_HOOKS_TEMPLATE = TELEMETRY_DIR / "synprivx.hooks.example.json"

sys.path.insert(0, str(TELEMETRY_DIR))
import collect  # noqa: E402
import summarize  # noqa: E402


def run_collector(
    payload: str,
    output_path: Path,
    project_root: Path,
    event_fallback: str | None = None,
) -> subprocess.CompletedProcess[str]:
    cmd = [
        sys.executable,
        str(COLLECT_SCRIPT),
        "--output",
        str(output_path),
        "--project-root",
        str(project_root),
    ]
    if event_fallback is not None:
        cmd.extend(["--event", event_fallback])
    return subprocess.run(
        cmd,
        input=payload,
        text=True,
        capture_output=True,
        check=False,
    )


class TelemetryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "workspace"
        self.root.mkdir()
        self.log_path = Path(self.tmp.name) / "events.jsonl"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_valid_and_malformed_events_fail_open(self) -> None:
        valid = json.dumps(
            {
                "hook_event_name": "sessionStart",
                "conversation_id": "conv-1",
                "model": "grok-4.7-high",
                "is_background_agent": False,
            }
        )
        res_valid = run_collector(valid, self.log_path, self.root)
        self.assertEqual(res_valid.returncode, 0)
        self.assertEqual(res_valid.stdout.strip(), "{}")

        res_bad = run_collector("{not-valid-json", self.log_path, self.root, event_fallback="stop")
        self.assertEqual(res_bad.returncode, 0)
        self.assertEqual(res_bad.stdout.strip(), "{}")

        res_empty = run_collector("", self.log_path, self.root)
        self.assertEqual(res_empty.returncode, 0)
        self.assertEqual(res_empty.stdout.strip(), "{}")

        lines = self.log_path.read_text(encoding="utf-8").splitlines()
        self.assertEqual(len(lines), 3)
        parsed = [json.loads(line) for line in lines]
        self.assertEqual(parsed[0]["event"], "sessionStart")
        self.assertTrue(parsed[1].get("parse_error"))
        self.assertEqual(parsed[1]["event"], "stop")
        self.assertTrue(parsed[2].get("parse_error"))

    def test_fail_open_on_unwritable_output(self) -> None:
        # Point --output at an existing directory so open(..., "ab") raises IsADirectoryError.
        bad_output = Path(self.tmp.name) / "not-a-file"
        bad_output.mkdir()
        res = run_collector(
            json.dumps({"hook_event_name": "sessionStart", "conversation_id": "conv-fail"}),
            bad_output,
            self.root,
        )
        self.assertEqual(res.returncode, 0)
        self.assertEqual(res.stdout.strip(), "{}")

    def test_missing_optional_fields(self) -> None:
        rec = collect.build_record(
            {"hook_event_name": "stop"},
            project_root=str(self.root),
        )
        self.assertEqual(rec["event"], "stop")
        self.assertNotIn("conversation_id", rec)
        self.assertNotIn("input_tokens", rec)
        self.assertNotIn("output_tokens", rec)

    def test_privacy_and_secret_leakage_prevention(self) -> None:
        secrets = [
            "SUPER_SECRET_PROMPT_TEXT_9911",
            "const API_KEY = 'sk-live-secret-12345';",
            "Bearer eyJhbGciOiJIUzI1NiJ9.secretpayload",
            "psql postgres://admin:hunter2@db.internal/prod",
            "SECRET_MCP_ARG_VALUE",
            "SECRET_MCP_RESULT_BODY",
            "SECRET_SUBAGENT_TASK_PROMPT",
            "SECRET_AGENT_FINAL_RESPONSE",
        ]

        payloads = [
            {
                "hook_event_name": "beforeSubmitPrompt",
                "conversation_id": "conv-priv",
                "prompt": secrets[0],
                "attachments": [{"name": "a"}],
            },
            {
                "hook_event_name": "beforeReadFile",
                "conversation_id": "conv-priv",
                "file_path": str(self.root / "src" / "Page.tsx"),
                "content": secrets[1],
                "tool_use_id": "tu-read-1",
            },
            {
                "hook_event_name": "beforeReadFile",
                "conversation_id": "conv-priv",
                "file_path": str(self.root / ".env.local"),
                "content": secrets[2],
                "tool_use_id": "tu-read-env",
            },
            {
                "hook_event_name": "beforeReadFile",
                "conversation_id": "conv-priv",
                "file_path": "/etc/passwd",
                "content": "root:x:0:0",
                "tool_use_id": "tu-read-ext",
            },
            {
                "hook_event_name": "afterShellExecution",
                "conversation_id": "conv-priv",
                "command": secrets[3],
                "output": secrets[2],
                "duration": 42,
                "tool_use_id": "tu-sh-1",
            },
            {
                "hook_event_name": "afterMCPExecution",
                "conversation_id": "conv-priv",
                "mcp_server_name": "fullstack-sync-ai",
                "tool_name": "get_task_context",
                "tool_input": json.dumps({"secret": secrets[4]}),
                "result_json": json.dumps({"content": [{"type": "text", "text": secrets[5]}], "isError": False}),
                "duration": 15,
                "tool_use_id": "tu-mcp-1",
            },
            {
                "hook_event_name": "subagentStart",
                "conversation_id": "conv-priv",
                "subagent_id": "sa-1",
                "subagent_type": "explore",
                "task": secrets[6],
            },
            {
                "hook_event_name": "afterAgentResponse",
                "conversation_id": "conv-priv",
                "generation_id": "gen-1",
                "text": secrets[7],
                "input_tokens": 100,
                "output_tokens": 20,
            },
        ]

        for p in payloads:
            res = run_collector(json.dumps(p), self.log_path, self.root)
            self.assertEqual(res.returncode, 0)
            self.assertEqual(res.stdout.strip(), "{}")

        raw_log = self.log_path.read_text(encoding="utf-8")
        for s in secrets:
            self.assertNotIn(s, raw_log)
        self.assertNotIn(".env.local", raw_log)
        self.assertNotIn("/etc/passwd", raw_log)

        records = [json.loads(line) for line in raw_log.splitlines()]
        # Prompt hash matches sha256
        expected_hash = hashlib.sha256(secrets[0].encode("utf-8")).hexdigest()
        self.assertEqual(records[0]["prompt_sha256"], expected_hash)
        # Safe project-relative path preserved
        self.assertEqual(records[1]["file_path"], "src/Page.tsx")
        self.assertEqual(records[1]["file_path_scope"], "project")
        # Sensitive and external paths redacted/hashed only
        self.assertNotIn("file_path", records[2])
        self.assertEqual(records[2]["file_path_scope"], "redacted")
        self.assertIn("file_path_sha256", records[2])
        self.assertNotIn("file_path", records[3])
        self.assertEqual(records[3]["file_path_scope"], "external")

    def test_concurrent_log_writes(self) -> None:
        workers = 12
        per_worker = 5

        def worker(idx: int) -> None:
            for j in range(per_worker):
                payload = json.dumps(
                    {
                        "hook_event_name": "postToolUse",
                        "conversation_id": "conv-conc",
                        "tool_name": "Grep",
                        "tool_use_id": f"tu-{idx}-{j}",
                        "duration": 3,
                    }
                )
                res = run_collector(payload, self.log_path, self.root)
                assert res.returncode == 0
                assert res.stdout.strip() == "{}"

        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
            list(ex.map(worker, range(workers)))

        lines = self.log_path.read_text(encoding="utf-8").splitlines()
        self.assertEqual(len(lines), workers * per_worker)
        for line in lines:
            obj = json.loads(line)
            self.assertEqual(obj["conversation_id"], "conv-conc")

    def test_deduplication_and_aggregation(self) -> None:
        events = [
            {
                "hook_event_name": "sessionStart",
                "conversation_id": "conv-agg",
                "model": "grok-4.7-high",
                "model_id": "grok-4.7-high-fast",
            },
            {
                "hook_event_name": "beforeSubmitPrompt",
                "conversation_id": "conv-agg",
                "generation_id": "gen-1",
                "prompt": "Explain ContentEditorPage",
            },
            # MCP call reported by BOTH afterMCPExecution and postToolUse
            {
                "hook_event_name": "afterMCPExecution",
                "conversation_id": "conv-agg",
                "mcp_server_name": "fullstack-sync-ai",
                "tool_name": "get_task_context",
                "tool_input": "{}",
                "result_json": json.dumps({"content": [{"type": "text", "text": "x" * 200}], "isError": False}),
                "duration": 25,
                "tool_use_id": "tu-mcp-1",
            },
            {
                "hook_event_name": "postToolUse",
                "conversation_id": "conv-agg",
                "tool_name": "MCP:get_task_context",
                "tool_input": {},
                "tool_output": "x" * 200,
                "duration": 25,
                "tool_use_id": "tu-mcp-1",
            },
            # File read #1 reported by BOTH beforeReadFile and postToolUse
            {
                "hook_event_name": "beforeReadFile",
                "conversation_id": "conv-agg",
                "file_path": str(self.root / "src" / "ContentEditorPage.tsx"),
                "content": "a" * 500,
                "tool_use_id": "tu-read-1",
            },
            {
                "hook_event_name": "postToolUse",
                "conversation_id": "conv-agg",
                "tool_name": "Read",
                "tool_input": {"file_path": str(self.root / "src" / "ContentEditorPage.tsx")},
                "tool_output": {"file_path": str(self.root / "src" / "ContentEditorPage.tsx"), "content_length": 500},
                "duration": 4,
                "tool_use_id": "tu-read-1",
            },
            # Repeated read of same file
            {
                "hook_event_name": "beforeReadFile",
                "conversation_id": "conv-agg",
                "file_path": str(self.root / "src" / "ContentEditorPage.tsx"),
                "content": "a" * 500,
                "tool_use_id": "tu-read-2",
            },
            # Grep call
            {
                "hook_event_name": "postToolUse",
                "conversation_id": "conv-agg",
                "tool_name": "Grep",
                "tool_input": {"pattern": "useEditor"},
                "tool_output": "matches",
                "duration": 7,
                "tool_use_id": "tu-grep-1",
            },
            # Failed tool call
            {
                "hook_event_name": "postToolUseFailure",
                "conversation_id": "conv-agg",
                "tool_name": "Read",
                "tool_input": {"file_path": str(self.root / "missing.ts")},
                "error_message": "not found",
                "failure_type": "error",
                "duration": 2,
                "tool_use_id": "tu-fail-1",
            },
            # Compaction event
            {
                "hook_event_name": "preCompact",
                "conversation_id": "conv-agg",
                "trigger": "auto",
                "context_tokens": 120000,
                "context_window_size": 200000,
                "context_usage_percent": 60.0,
                "message_count": 24,
                "messages_to_compact": 10,
                "is_first_compaction": True,
            },
            # Duplicate turn token usage across afterAgentResponse and stop for gen-1
            {
                "hook_event_name": "afterAgentResponse",
                "conversation_id": "conv-agg",
                "generation_id": "gen-1",
                "text": "done",
                "input_tokens": 1000,
                "output_tokens": 200,
                "cache_read_tokens": 5000,
                "cache_write_tokens": 300,
            },
            {
                "hook_event_name": "stop",
                "conversation_id": "conv-agg",
                "generation_id": "gen-1",
                "status": "completed",
                "loop_count": 0,
                "input_tokens": 1000,
                "output_tokens": 200,
                "cache_read_tokens": 5000,
                "cache_write_tokens": 300,
            },
            {
                "hook_event_name": "sessionEnd",
                "conversation_id": "conv-agg",
                "duration_ms": 12345,
                "final_status": "completed",
            },
        ]

        for ev in events:
            res = run_collector(json.dumps(ev), self.log_path, self.root)
            self.assertEqual(res.returncode, 0)

        report = summarize.summarize_file(str(self.log_path), conversation_id="conv-agg")
        self.assertEqual(len(report["conversations"]), 1)
        c = report["conversations"][0]

        # Tokens deduplicated (not doubled to 2000/400/10000/600)
        self.assertEqual(c["tokens"]["input_tokens"], 1000)
        self.assertEqual(c["tokens"]["output_tokens"], 200)
        self.assertEqual(c["tokens"]["cache_read_tokens"], 5000)
        self.assertEqual(c["tokens"]["cache_write_tokens"], 300)
        self.assertEqual(c["tokens"]["turns_with_token_usage"], 1)
        self.assertEqual(c["tokens"]["duplicate_token_events_deduped"], 1)

        # MCP deduplicated
        self.assertEqual(c["mcp"]["calls"], 1)
        self.assertGreater(c["mcp"]["response_bytes"], 200)

        # File reads deduplicated (2 reads of 1 unique file -> 1 repeated)
        self.assertEqual(c["file_reads"]["reads"], 2)
        self.assertEqual(c["file_reads"]["unique_files"], 1)
        self.assertEqual(c["file_reads"]["repeated_reads"], 1)
        self.assertEqual(c["file_reads"]["bytes"], 1000)

        # Grep & total tools deduplicated (tu-mcp-1, tu-read-1, tu-read-2, tu-grep-1, tu-fail-1 = 5)
        self.assertEqual(c["grep_calls"], 1)
        self.assertEqual(c["tools"]["observed_calls"], 5)
        self.assertEqual(c["tools"]["failures"], 1)
        self.assertEqual(c["tools"]["duplicate_tool_events_deduped"], 2)

        # Unavailable metrics stay None (never 0)
        self.assertIsNone(c["model_request_count"])
        self.assertIsNone(c["glob_calls"])

        # Duration & compaction
        self.assertEqual(c["duration"]["session_duration_ms"], 12345)
        self.assertEqual(c["compaction"]["events"], 1)
        self.assertEqual(c["compaction"]["max_context_tokens"], 120000)

        # CLI markdown rendering reports unavailable explicitly
        cli_res = subprocess.run(
            [sys.executable, str(SUMMARIZE_SCRIPT), str(self.log_path), "--format", "markdown"],
            text=True,
            capture_output=True,
            check=True,
        )
        self.assertIn("| Model request count | unavailable |", cli_res.stdout)
        self.assertIn("| Glob calls | unavailable |", cli_res.stdout)

    def test_unavailable_tokens_not_reported_as_zero(self) -> None:
        run_collector(
            json.dumps({"hook_event_name": "sessionStart", "conversation_id": "conv-empty"}),
            self.log_path,
            self.root,
        )
        report = summarize.summarize_file(str(self.log_path), conversation_id="conv-empty")
        c = report["conversations"][0]
        self.assertIsNone(c["tokens"]["input_tokens"])
        self.assertIsNone(c["tokens"]["input_tokens_inclusive"])
        self.assertIsNone(c["tokens"]["uncached_input_tokens"])
        self.assertIsNone(c["tokens"]["output_tokens"])
        self.assertIsNone(c["tokens"]["cache_read_tokens"])
        self.assertIsNone(c["tokens"]["cache_write_tokens"])
        self.assertIsNone(c["tokens"]["total_tokens"])
        self.assertEqual(c["tokens"]["accounting_status"], "unavailable")
        self.assertIsNone(c["duration"]["session_duration_ms"])

    def test_verified_smoke_test_and_a2_token_accounting(self) -> None:
        cases = [
            (
                "conv-smoke",
                32413,
                12288,
                0,
                395,
                20125,
                32808,
            ),
            (
                "conv-a2",
                134740,
                107520,
                0,
                4694,
                27220,
                139434,
            ),
        ]
        for cid, inp, cread, cwrite, out, expected_uncached, expected_total in cases:
            for ev_name in ("afterAgentResponse", "stop"):
                payload = {
                    "hook_event_name": ev_name,
                    "conversation_id": cid,
                    "generation_id": f"gen-{cid}",
                    "model": "grok-4.7-high",
                    "model_id": "grok-4.7",
                    "input_tokens": inp,
                    "cache_read_tokens": cread,
                    "cache_write_tokens": cwrite,
                    "output_tokens": out,
                }
                res = run_collector(json.dumps(payload), self.log_path, self.root)
                self.assertEqual(res.returncode, 0)

            report = summarize.summarize_file(str(self.log_path), conversation_id=cid)
            c = report["conversations"][0]
            tok = c["tokens"]
            self.assertEqual(tok["input_tokens"], inp)
            self.assertEqual(tok["input_tokens_inclusive"], inp)
            self.assertEqual(tok["cache_read_tokens"], cread)
            self.assertEqual(tok["cache_write_tokens"], cwrite)
            self.assertEqual(tok["output_tokens"], out)
            self.assertEqual(tok["uncached_input_tokens"], expected_uncached)
            self.assertEqual(tok["total_tokens"], expected_total)
            self.assertEqual(tok["accounting_status"], "verified")
            self.assertEqual(tok["duplicate_token_events_deduped"], 1)
            self.assertEqual(c["models"], ["grok-4.7-high"])
            self.assertEqual(c["model_ids"], ["grok-4.7"])

            md = summarize.render_markdown(report)
            self.assertIn("| Model (hook `model`) | grok-4.7-high |", md)
            self.assertIn("| Model ID (hook `model_id`) | grok-4.7 |", md)
            self.assertIn(f"| Uncached input tokens (derived: `input_tokens - cache_read_tokens`) | {expected_uncached} |", md)
            self.assertIn(f"| Total tokens (derived: `input_tokens + output_tokens`) | {expected_total} |", md)

    def test_nonzero_cache_write_marks_derived_totals_unverified(self) -> None:
        payload = {
            "hook_event_name": "stop",
            "conversation_id": "conv-cwrite",
            "generation_id": "gen-cw",
            "input_tokens": 10000,
            "cache_read_tokens": 4000,
            "cache_write_tokens": 1500,
            "output_tokens": 250,
        }
        res = run_collector(json.dumps(payload), self.log_path, self.root)
        self.assertEqual(res.returncode, 0)
        report = summarize.summarize_file(str(self.log_path), conversation_id="conv-cwrite")
        tok = report["conversations"][0]["tokens"]
        self.assertEqual(tok["input_tokens"], 10000)
        self.assertEqual(tok["cache_read_tokens"], 4000)
        self.assertEqual(tok["cache_write_tokens"], 1500)
        self.assertEqual(tok["output_tokens"], 250)
        self.assertIsNone(tok["uncached_input_tokens"])
        self.assertIsNone(tok["total_tokens"])
        self.assertEqual(tok["accounting_status"], "unverified_nonzero_cache_write")

    def test_synprivx_hooks_template_valid_and_all_events_covered(self) -> None:
        data = json.loads(SYNPRIVX_HOOKS_TEMPLATE.read_text(encoding="utf-8"))
        self.assertEqual(data["version"], 1)
        self.assertEqual(set(data["hooks"].keys()), set(collect.SUPPORTED_EVENTS))
        for entries in data["hooks"].values():
            self.assertEqual(len(entries), 1)
            self.assertIs(entries[0]["failClosed"], False)
            self.assertIn("collect.py", entries[0]["command"])


if __name__ == "__main__":
    unittest.main()
