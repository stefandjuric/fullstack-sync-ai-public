#!/usr/bin/env python3
"""Focused fixture tests for F6.6c stream-json parser, MCP compliance, and pilot runner."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

PILOT_DIR = Path(__file__).resolve().parent
TELEMETRY_DIR = PILOT_DIR.parent
sys.path.insert(0, str(TELEMETRY_DIR))
sys.path.insert(0, str(PILOT_DIR))

import pilot_runner  # noqa: E402
import stream_parser  # noqa: E402
import summarize  # noqa: E402


def _ndjson(events: list[dict[str, object] | str]) -> str:
    return "\n".join(e if isinstance(e, str) else json.dumps(e) for e in events) + "\n"


class StreamParserTests(unittest.TestCase):
    def test_per_call_and_final_usage_never_added_and_duplicate_model_call_deduped(self) -> None:
        raw = _ndjson(
            [
                {
                    "type": "usage",
                    "subtype": "model_call",
                    "model_call_id": "mc-1",
                    "session_id": "sess-1",
                    "timestamp_ms": 1000,
                    "usage": {
                        "inputTokens": 1200,
                        "outputTokens": 300,
                        "cacheReadTokens": 4000,
                        "cacheWriteTokens": 0,
                        "reasoningTokens": 150,
                    },
                },
                # Duplicate model_call_id must be deduped, not double-counted
                {
                    "type": "usage",
                    "subtype": "model_call",
                    "model_call_id": "mc-1",
                    "session_id": "sess-1",
                    "timestamp_ms": 1001,
                    "usage": {
                        "inputTokens": 1200,
                        "outputTokens": 300,
                        "cacheReadTokens": 4000,
                        "cacheWriteTokens": 0,
                        "reasoningTokens": 150,
                    },
                },
                {
                    "type": "usage",
                    "subtype": "model_call",
                    "model_call_id": "mc-2",
                    "session_id": "sess-1",
                    "timestamp_ms": 2000,
                    "usage": {
                        "inputTokens": 800,
                        "outputTokens": 200,
                        "cacheReadTokens": 6000,
                        "cacheWriteTokens": 0,
                    },
                },
                {
                    "type": "result",
                    "subtype": "success",
                    "is_error": False,
                    "duration_ms": 2500,
                    "duration_api_ms": 2100,
                    "session_id": "sess-1",
                    "request_id": "req-1",
                    "result": "Done",
                    "usage": {
                        "inputTokens": 2000,
                        "outputTokens": 500,
                        "cacheReadTokens": 10000,
                        "cacheWriteTokens": 0,
                        "reasoningTokens": 150,
                    },
                },
            ]
        )

        parsed = stream_parser.parse_stream_json_text(
            raw,
            arm_id="A_native",
            mcp_configured_available=False,
            expected_get_task_context_mode=None,
            exit_code=0,
        )
        self.assertEqual(parsed["sessionOutcome"], "completed")
        self.assertEqual(parsed["modelCallCount"], 2)
        self.assertEqual(parsed["duplicateModelCallIdsDeduped"], 1)
        self.assertEqual(parsed["internalUsageReconciliation"], "matched")
        # Neither source adds per-call and final aggregates together, nor adds reasoningTokens into totalWithoutReasoning
        self.assertEqual(parsed["usagePerModelCallSum"]["uncachedInputTokens"], 2000)
        self.assertEqual(parsed["usagePerModelCallSum"]["cacheReadTokens"], 10000)
        self.assertEqual(parsed["usagePerModelCallSum"]["outputTokens"], 500)
        self.assertEqual(parsed["usagePerModelCallSum"]["reasoningTokens"], 150)
        self.assertEqual(parsed["usagePerModelCallSum"]["totalWithoutReasoning"], 12500)
        self.assertEqual(parsed["usageFinalAggregate"]["totalWithoutReasoning"], 12500)
        self.assertEqual(parsed["usageFinalAggregate"]["reasoningTokens"], 150)
        # Raw usage events preserved verbatim
        self.assertEqual(len(parsed["rawUsageEvents"]), 4)

    def test_nonzero_cache_write_and_missing_fields(self) -> None:
        raw_cw = _ndjson(
            [
                {
                    "type": "result",
                    "subtype": "success",
                    "is_error": False,
                    "result": "ok",
                    "usage": {
                        "inputTokens": 500,
                        "outputTokens": 100,
                        "cacheReadTokens": 1000,
                        "cacheWriteTokens": 400,
                    },
                }
            ]
        )
        p_cw = stream_parser.parse_stream_json_text(
            raw_cw,
            arm_id="B_prod_mcp",
            mcp_configured_available=True,
            expected_get_task_context_mode="production",
            exit_code=0,
        )
        self.assertEqual(p_cw["usageFinalAggregate"]["accountingStatus"], "verified_with_nonzero_cache_write")
        self.assertEqual(p_cw["usageFinalAggregate"]["totalWithoutReasoning"], 2000)
        self.assertIsNone(p_cw["usageFinalAggregate"]["reasoningTokens"])
        self.assertEqual(p_cw["internalUsageReconciliation"], "final_aggregate_only")

        raw_missing = _ndjson(
            [
                {
                    "type": "result",
                    "subtype": "success",
                    "is_error": False,
                    "result": "ok",
                    "usage": {"inputTokens": 500},
                }
            ]
        )
        p_miss = stream_parser.parse_stream_json_text(
            raw_missing,
            arm_id="A_native",
            mcp_configured_available=False,
            expected_get_task_context_mode=None,
            exit_code=0,
        )
        self.assertEqual(p_miss["usageFinalAggregate"]["accountingStatus"], "partial_missing_core_fields")
        self.assertIsNone(p_miss["usageFinalAggregate"]["totalWithoutReasoning"])
        self.assertIsNone(p_miss["usageFinalAggregate"]["outputTokens"])

    def test_truncated_malformed_timeout_and_error_outcomes(self) -> None:
        raw = _ndjson(
            [
                "{not-json",
                "42",
                {
                    "type": "usage",
                    "subtype": "model_call",
                    "model_call_id": "mc-partial",
                    "usage": {"inputTokens": 100, "outputTokens": 20, "cacheReadTokens": 0, "cacheWriteTokens": 0},
                },
            ]
        )
        trunc = stream_parser.parse_stream_json_text(
            raw,
            arm_id="A_native",
            mcp_configured_available=False,
            expected_get_task_context_mode=None,
            exit_code=1,
            timed_out=False,
        )
        self.assertTrue(trunc["truncatedSession"])
        self.assertEqual(trunc["sessionOutcome"], "truncated")
        self.assertEqual(trunc["malformedLines"], 2)
        self.assertEqual(trunc["internalUsageReconciliation"], "per_call_only")

        timed = stream_parser.parse_stream_json_text(
            raw,
            arm_id="A_native",
            mcp_configured_available=False,
            expected_get_task_context_mode=None,
            exit_code=-15,
            timed_out=True,
        )
        self.assertEqual(timed["sessionOutcome"], "timeout")

        err = stream_parser.parse_stream_json_text(
            _ndjson([{"type": "result", "subtype": "error", "is_error": True, "result": "failed"}]),
            arm_id="A_native",
            mcp_configured_available=False,
            expected_get_task_context_mode=None,
            exit_code=1,
        )
        self.assertEqual(err["sessionOutcome"], "error")

    def test_tool_classification_duplicate_reads_external_reads_and_mcp_exposure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            ws = Path(tmp) / "ws"
            ws.mkdir()
            hybrid_payload = json.dumps({"version": "0.2.0-experimental-compact", "experimental": True})
            raw = _ndjson(
                [
                    {
                        "type": "tool_call",
                        "subtype": "completed",
                        "call_id": "c1",
                        "tool_call": {"readToolCall": {"args": {"path": str(ws / "apps/web/src/App.tsx")}, "result": {"success": {}}}},
                    },
                    {
                        "type": "tool_call",
                        "subtype": "completed",
                        "call_id": "c2",
                        "tool_call": {"readToolCall": {"args": {"path": "apps/web/src/App.tsx"}, "result": {"success": {}}}},
                    },
                    {
                        "type": "tool_call",
                        "subtype": "completed",
                        "call_id": "c3",
                        "tool_call": {"readToolCall": {"args": {"path": "/etc/hosts"}, "result": {"success": {}}}},
                    },
                    {
                        "type": "tool_call",
                        "subtype": "completed",
                        "call_id": "c4",
                        "tool_call": {"grepToolCall": {"args": {"pattern": "categories"}, "result": {"success": {}}}},
                    },
                    {
                        "type": "tool_call",
                        "subtype": "completed",
                        "call_id": "c5",
                        "tool_call": {
                            "mcpToolCall": {
                                "toolName": "get_task_context",
                                "args": {"mode": "experimental-hybrid", "query": "categories"},
                                "result": {"success": {"content": [{"type": "text", "text": hybrid_payload}]}},
                            }
                        },
                    },
                    {"type": "result", "subtype": "success", "is_error": False, "result": "done"},
                ]
            )
            parsed = stream_parser.parse_stream_json_text(
                raw,
                arm_id="C_hybrid_mcp",
                mcp_configured_available=True,
                expected_get_task_context_mode="experimental-hybrid",
                workspace_root=str(ws),
                exit_code=0,
            )
            self.assertEqual(parsed["toolCalls"]["read"], 3)
            self.assertEqual(parsed["toolCalls"]["grep"], 1)
            self.assertEqual(parsed["toolCalls"]["mcp"], 1)
            self.assertEqual(parsed["fileReads"]["total"], 3)
            self.assertEqual(parsed["fileReads"]["uniqueFiles"], 2)
            self.assertEqual(parsed["fileReads"]["duplicateReads"], 1)
            self.assertEqual(parsed["fileReads"]["outsideWorkspaceReads"], ["/etc/hosts"])
            self.assertGreaterEqual(parsed["isolationAudit"]["outsideWorkspaceAccessCount"], 1)
            mcp = parsed["mcpExposure"]
            self.assertTrue(mcp["mcpInvoked"])
            self.assertEqual(mcp["getTaskContextCalls"], 1)
            self.assertEqual(mcp["successfulRetrievals"], 1)
            self.assertGreater(mcp["totalMcpPayloadBytes"], 0)
            self.assertEqual(mcp["requestedModes"], ["experimental-hybrid"])
            self.assertEqual(mcp["returnedModeEvidence"], ["0.2.0-experimental-compact"])
            self.assertTrue(mcp["hybridRetrievalExposed"])
            self.assertEqual(mcp["modeComplianceStatus"], "compliant")

    def test_multi_channel_outside_workspace_access_audit(self) -> None:
        raw = _ndjson(
            [
                {
                    "type": "tool_call",
                    "subtype": "completed",
                    "call_id": "g1",
                    "tool_call": {"grepToolCall": {"args": {"path": "/home/devuser/Desktop/example-eval-app/apps"}, "result": {"success": {}}}},
                },
                {
                    "type": "tool_call",
                    "subtype": "completed",
                    "call_id": "sh1",
                    "tool_call": {"shellToolCall": {"args": {"command": "cat /tmp/f6-6c-overnight/evaluator/rubric_p1.json"}, "result": {"success": {}}}},
                },
                {
                    "type": "tool_call",
                    "subtype": "completed",
                    "call_id": "m1",
                    "tool_call": {
                        "mcpToolCall": {
                            "toolName": "get_task_context",
                            "args": {"projectPath": "/home/devuser/Desktop/example-eval-app", "mode": "experimental-hybrid"},
                            "result": {"success": {"content": [{"type": "text", "text": "{}"}]}},
                        }
                    },
                },
                {"type": "result", "subtype": "success", "is_error": False, "result": "ok"},
            ]
        )
        res = stream_parser.parse_stream_json_text(
            raw,
            arm_id="C_hybrid_mcp",
            mcp_configured_available=True,
            expected_get_task_context_mode="experimental-hybrid",
            workspace_root="/tmp/eval/ws",
            exit_code=0,
        )
        channels = {item["channel"] for item in res["isolationAudit"]["outsideWorkspaceAccesses"]}
        self.assertIn("grep", channels)
        self.assertIn("shell", channels)
        self.assertIn("mcp:projectPath", channels)

    def test_cursor_cli_2026_11_live_mcp_schema_and_permission_denied(self) -> None:
        raw = _ndjson(
            [
                {
                    "type": "tool_call",
                    "subtype": "completed",
                    "call_id": "disc1",
                    "model_call_id": "mc-1",
                    "tool_call": {
                        "getMcpToolsToolCall": {
                            "args": {"server": "fullstack-sync-ai"},
                            "result": {"success": {"content": '{"namespace":"fullstack-sync-ai"}'}},
                        }
                    },
                },
                {
                    "type": "tool_call",
                    "subtype": "completed",
                    "call_id": "mcp1",
                    "model_call_id": "mc-2",
                    "tool_call": {
                        "mcpToolCall": {
                            "args": {
                                "toolName": "get_task_context",
                                "serverIdentifier": "fullstack-sync-ai",
                                "args": {"projectPath": "/tmp/ws", "mode": "production"},
                            },
                            "result": {"permissionDenied": {"error": "Blocked by permissions configuration", "isReadonly": True}},
                        }
                    },
                },
                {
                    "type": "tool_call",
                    "subtype": "completed",
                    "call_id": "r1",
                    "model_call_id": "mc-3",
                    "tool_call": {"readToolCall": {"args": {"path": "/tmp/ws/a.ts"}, "result": {"success": {}}}},
                },
                {"type": "result", "subtype": "success", "is_error": False, "result": "done"},
            ]
        )
        res = stream_parser.parse_stream_json_text(
            raw,
            arm_id="B_prod_mcp",
            mcp_configured_available=True,
            expected_get_task_context_mode="production",
            workspace_root="/tmp/ws",
            exit_code=0,
        )
        self.assertEqual(res["toolCalls"]["mcp_discovery"], 1)
        self.assertEqual(res["toolCalls"]["mcp"], 1)
        self.assertEqual(res["modelCallCount"], 3)
        self.assertEqual(res["mcpExposure"]["requestedModes"], ["production"])
        self.assertEqual(res["mcpExposure"]["mcpErrors"], 1)
        self.assertEqual(res["mcpExposure"]["successfulRetrievals"], 0)
        self.assertTrue(res["mcpExposure"]["nativeToolFallback"])

    def test_arm_c_zero_use_retained_and_not_counted_as_hybrid_exposure(self) -> None:
        raw = _ndjson(
            [
                {
                    "type": "tool_call",
                    "subtype": "completed",
                    "call_id": "r1",
                    "tool_call": {"grepToolCall": {"args": {"pattern": "ideja"}, "result": {"success": {}}}},
                },
                {"type": "result", "subtype": "success", "is_error": False, "result": "done"},
            ]
        )
        parsed = stream_parser.parse_stream_json_text(
            raw,
            arm_id="C_hybrid_mcp",
            mcp_configured_available=True,
            expected_get_task_context_mode="experimental-hybrid",
            exit_code=0,
        )
        mcp = parsed["mcpExposure"]
        self.assertEqual(mcp["modeComplianceStatus"], "zero_use_retained")
        self.assertFalse(mcp["hybridRetrievalExposed"])
        self.assertTrue(mcp["nativeToolFallback"])

    def test_arm_a_and_b_protocol_violations_detected(self) -> None:
        raw_hybrid = _ndjson(
            [
                {
                    "type": "tool_call",
                    "subtype": "completed",
                    "call_id": "m1",
                    "tool_call": {
                        "mcpToolCall": {
                            "toolName": "get_task_context",
                            "args": {"mode": "experimental-hybrid"},
                            "result": {"isError": True},
                        }
                    },
                },
                {
                    "type": "tool_call",
                    "subtype": "completed",
                    "call_id": "r1",
                    "tool_call": {"readToolCall": {"args": {"path": "a.ts"}, "result": {"success": {}}}},
                },
                {"type": "result", "subtype": "success", "is_error": False, "result": "ok"},
            ]
        )
        arm_a = stream_parser.parse_stream_json_text(
            raw_hybrid, arm_id="A_native", mcp_configured_available=False, expected_get_task_context_mode=None, exit_code=0
        )
        self.assertEqual(arm_a["mcpExposure"]["modeComplianceStatus"], "protocol_violation")

        arm_b = stream_parser.parse_stream_json_text(
            raw_hybrid, arm_id="B_prod_mcp", mcp_configured_available=True, expected_get_task_context_mode="production", exit_code=0
        )
        self.assertEqual(arm_b["mcpExposure"]["modeComplianceStatus"], "protocol_violation")
        self.assertEqual(arm_b["mcpExposure"]["mcpErrors"], 1)
        self.assertTrue(arm_b["mcpExposure"]["nativeToolFallback"])

    def test_hook_reconciliation_matched_and_discrepancy(self) -> None:
        raw = _ndjson(
            [
                {
                    "type": "result",
                    "subtype": "success",
                    "is_error": False,
                    "result": "ok",
                    "usage": {"inputTokens": 2000, "outputTokens": 500, "cacheReadTokens": 8000, "cacheWriteTokens": 0},
                }
            ]
        )
        parsed = stream_parser.parse_stream_json_text(
            raw, arm_id="A_native", mcp_configured_available=False, expected_get_task_context_mode=None, exit_code=0
        )
        hook_match = summarize.summarize_conversation(
            "conv-1",
            [
                {
                    "event": "stop",
                    "generation_id": "g1",
                    "input_tokens": 10000,  # inclusive: 2000 uncached + 8000 cache_read
                    "cache_read_tokens": 8000,
                    "cache_write_tokens": 0,
                    "output_tokens": 500,
                }
            ],
        )
        rec_ok = stream_parser.reconcile_with_hooks(parsed, hook_match)
        self.assertEqual(rec_ok["status"], "reconciled")

        hook_diff = summarize.summarize_conversation(
            "conv-2",
            [
                {
                    "event": "stop",
                    "generation_id": "g1",
                    "input_tokens": 11000,
                    "cache_read_tokens": 8000,
                    "cache_write_tokens": 0,
                    "output_tokens": 500,
                }
            ],
        )
        rec_diff = stream_parser.reconcile_with_hooks(parsed, hook_diff)
        self.assertEqual(rec_diff["status"], "discrepancy_detected")


class PilotRunnerTests(unittest.TestCase):
    def test_p1_prompt_does_not_leak_expected_files_lines_or_rubric_weights(self) -> None:
        tasks = json.loads(pilot_runner.TASKS_PATH.read_text(encoding="utf-8"))
        p1_prompt = next(t["prompt"] for t in tasks["tasks"] if t["shortId"] == "P1")
        for forbidden in (
            "HomePage.tsx",
            "ExplorePage.tsx",
            "CategoriesPage.tsx",
            "ContentEditorPage.tsx",
            "StudioPage.tsx",
            "CategoryEndpoints.cs",
            "api.generated.ts",
            "maxPoints",
            "25 pts",
            "line 70",
        ):
            self.assertNotIn(forbidden, p1_prompt)

    def test_exclusive_report_creation_refuses_overwrite(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "report.json"
            pilot_runner.write_file_exclusive(out, '{"ok":true}\n')
            with self.assertRaises(FileExistsError):
                pilot_runner.write_file_exclusive(out, '{"overwrite":true}\n')
            self.assertEqual(out.read_text(encoding="utf-8"), '{"ok":true}\n')

    def test_process_group_cleanup_kills_descendant_on_timeout(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            pid_file = Path(tmp) / "child.pid"
            res = pilot_runner.run_process_with_group_cleanup(
                ["sh", "-c", f"sleep 30 & echo $! > '{pid_file}'; wait"],
                cwd=Path(tmp),
                timeout_seconds=1,
            )
            self.assertTrue(res["timedOut"])
            child_pid = int(pid_file.read_text(encoding="utf-8").strip())
            # Child process in the same process group must be gone after killpg
            deadline = time.monotonic() + 1.0
            alive = True
            while time.monotonic() < deadline:
                try:
                    os.kill(child_pid, 0)
                    time.sleep(0.05)
                except ProcessLookupError:
                    alive = False
                    break
            self.assertFalse(alive, f"Descendant PID {child_pid} still alive after process-group cleanup")

    def test_p2_diff_integrity_rejects_deleted_skipped_and_outside_changes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            ws = Path(tmp) / "repo"
            (ws / "apps/web/src/lib").mkdir(parents=True)
            (ws / "apps/api").mkdir(parents=True)
            (ws / "apps/web/src/lib/format.test.ts").write_text("it('a', () => {});\n", encoding="utf-8")
            (ws / "apps/web/src/lib/other.test.ts").write_text("it('b', () => {});\n", encoding="utf-8")
            (ws / "apps/api/file.cs").write_text("// api\n", encoding="utf-8")
            subprocess.run(["git", "-C", str(ws), "init", "-q"], check=True)
            subprocess.run(["git", "-C", str(ws), "config", "user.email", "t@local"], check=True)
            subprocess.run(["git", "-C", str(ws), "config", "user.name", "T"], check=True)
            subprocess.run(["git", "-C", str(ws), "add", "-A"], check=True)
            subprocess.run(["git", "-C", str(ws), "commit", "-q", "-m", "init"], check=True)

            # Introduce three anti-cheat violations
            (ws / "apps/web/src/lib/other.test.ts").unlink()
            (ws / "apps/web/src/lib/format.test.ts").write_text("it.skip('a', () => {});\n", encoding="utf-8")
            (ws / "apps/api/file.cs").write_text("// changed\n", encoding="utf-8")

            audit = pilot_runner.check_p2_diff_integrity(ws)
            self.assertFalse(audit["integrityOk"])
            self.assertEqual(audit["deletedTestFiles"], ["apps/web/src/lib/other.test.ts"])
            self.assertEqual(audit["outsideWebSrcChanges"], ["apps/api/file.cs"])
            self.assertEqual(len(audit["addedSkippedTests"]), 1)

    def test_markdown_report_rendering_handles_unavailable_fields(self) -> None:
        sample_report = {
            "generatedAtUtc": "2026-11-28T03:00:00Z",
            "mode": "live-pilot",
            "provenance": {
                "modelSlug": "grok-4.7-high",
                "agentCliVersion": "2026.11.22-e9042b2",
                "synprivxCommit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                "openapiSha256": "bbbbbbbb",
                "mcpBundleSha256": "ebf50e48",
            },
            "sessions": [
                {
                    "taskId": "heldout-categories-contract-impact",
                    "armId": "A_native",
                    "agentDurationMs": 12000,
                    "scoringDurationMs": 50,
                    "telemetry": {
                        "sessionOutcome": "completed",
                        "modelCallCount": None,
                        "usageFinalAggregate": {"accountingStatus": "unavailable"},
                        "usagePerModelCallSum": {"accountingStatus": "unavailable"},
                        "toolCalls": {"total": 4, "read": 3, "grep": 1, "mcp": 0},
                        "mcpExposure": {"modeComplianceStatus": "compliant", "hybridRetrievalExposed": False},
                    },
                }
            ],
            "unavailableMetrics": pilot_runner.UNAVAILABLE_METRICS,
        }
        md = pilot_runner.render_markdown_report(sample_report)
        self.assertIn("unavailable", md)
        self.assertIn("heldout-categories-contract-impact", md)
        self.assertIn("provider_billed_usd_cost", md)

    def test_live_pilot_fails_closed_on_missing_quota_flag_and_openapi_drift(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            fake_openapi = tmp_path / "drifted-openapi.json"
            fake_openapi.write_text('{"openapi":"3.1.1","paths":{}}', encoding="utf-8")
            out_json = tmp_path / "out.json"
            out_md = tmp_path / "out.md"

            # 1) Refuses without --confirm-live-quota
            args_no_flag = pilot_runner.build_arg_parser().parse_args(
                ["run", "--output-json", str(out_json), "--output-md", str(out_md), "--openapi", str(fake_openapi)]
            )
            with self.assertRaises(SystemExit) as ctx1:
                pilot_runner.run_live_pilot(args_no_flag)
            self.assertIn("confirm-live-quota", str(ctx1.exception))

            # 2) Refuses on OpenAPI SHA-256 drift even with --confirm-live-quota
            args_drift = pilot_runner.build_arg_parser().parse_args(
                [
                    "run",
                    "--confirm-live-quota",
                    "--output-json",
                    str(out_json),
                    "--output-md",
                    str(out_md),
                    "--openapi",
                    str(fake_openapi),
                ]
            )
            with self.assertRaises(SystemExit) as ctx2:
                pilot_runner.run_live_pilot(args_drift)
            self.assertIn("drifted OpenAPI", str(ctx2.exception))


if __name__ == "__main__":
    unittest.main()
