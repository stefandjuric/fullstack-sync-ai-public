#!/usr/bin/env python3
"""Passive, metadata-only Cursor hook telemetry collector.

Reads a Cursor hook JSON payload from stdin, appends a single privacy-safe
metadata record to a local JSONL file, and always prints `{}` to stdout
with exit code 0 (fail-open).
"""

from __future__ import annotations

import argparse
import datetime as dt
import fcntl
import hashlib
import json
import os
import posixpath
import sys
from typing import Any

SCHEMA_VERSION = "1.0.0"

SUPPORTED_EVENTS = frozenset(
    {
        "sessionStart",
        "sessionEnd",
        "beforeSubmitPrompt",
        "postToolUse",
        "postToolUseFailure",
        "afterMCPExecution",
        "beforeReadFile",
        "afterShellExecution",
        "preCompact",
        "subagentStart",
        "subagentStop",
        "stop",
        "afterAgentResponse",
    }
)

SENSITIVE_BASENAMES = frozenset(
    {
        ".env",
        ".npmrc",
        ".netrc",
        "id_rsa",
        "id_ed25519",
        "credentials.json",
        "secrets.json",
    }
)

SENSITIVE_SUFFIXES = (".pem", ".key", ".p12", ".pfx")


def utf8_byte_len(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, str):
        return len(value.encode("utf-8", errors="replace"))
    if isinstance(value, (bytes, bytearray)):
        return len(value)
    try:
        serialized = json.dumps(value, separators=(",", ":"), ensure_ascii=False)
        return len(serialized.encode("utf-8", errors="replace"))
    except (TypeError, ValueError):
        return None


def sha256_text(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    return hashlib.sha256(value.encode("utf-8", errors="replace")).hexdigest()


def non_empty_str(value: Any) -> str | None:
    if isinstance(value, str) and value != "":
        return value
    return None


def opt_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return None


def opt_num(value: Any) -> int | float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return value
    return None


def opt_bool(value: Any) -> bool | None:
    if isinstance(value, bool):
        return value
    return None


def _is_sensitive_path(rel_posix: str) -> bool:
    parts = [p.lower() for p in rel_posix.split("/") if p]
    if not parts:
        return False
    base = parts[-1]
    if base in SENSITIVE_BASENAMES:
        return True
    if base.startswith(".env.") and base != ".env.example":
        return True
    if base.endswith(SENSITIVE_SUFFIXES):
        return True
    if "secret" in base or "credential" in base:
        return True
    return False


def sanitize_file_path(raw_path: Any, project_root: str) -> dict[str, Any]:
    path_str = non_empty_str(raw_path)
    if path_str is None:
        return {}
    try:
        root_abs = os.path.abspath(project_root)
        candidate = (
            os.path.abspath(path_str)
            if os.path.isabs(path_str)
            else os.path.abspath(os.path.join(root_abs, path_str))
        )
        path_hash = hashlib.sha256(candidate.encode("utf-8", errors="replace")).hexdigest()
        common = os.path.commonpath([root_abs, candidate])
        if common == root_abs:
            rel = os.path.relpath(candidate, root_abs)
            rel_posix = posixpath.normpath(rel.replace(os.sep, "/"))
            if _is_sensitive_path(rel_posix):
                return {
                    "file_path_sha256": path_hash,
                    "file_path_scope": "redacted",
                }
            return {
                "file_path": rel_posix,
                "file_path_sha256": path_hash,
                "file_path_scope": "project",
            }
        return {
            "file_path_sha256": path_hash,
            "file_path_scope": "external",
        }
    except (ValueError, OSError):
        return {
            "file_path_sha256": sha256_text(path_str),
            "file_path_scope": "unknown",
        }


def _extract_mcp_error_flag(result_json: Any) -> bool | None:
    if not isinstance(result_json, str) or not result_json:
        return None
    try:
        parsed = json.loads(result_json)
    except (TypeError, ValueError):
        return None
    if not isinstance(parsed, dict):
        return None
    if isinstance(parsed.get("isError"), bool):
        return parsed["isError"]
    if "error" in parsed or parsed.get("permissionDenied") is True or parsed.get("rejected") is True:
        return True
    return False


def build_record(
    payload: Any,
    *,
    project_root: str,
    fallback_event: str | None = None,
    now_utc: dt.datetime | None = None,
) -> dict[str, Any]:
    now = now_utc or dt.datetime.now(dt.timezone.utc)
    ts_utc = now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"
    ts_epoch_ms = int(now.timestamp() * 1000)

    if not isinstance(payload, dict):
        return {
            "schema_version": SCHEMA_VERSION,
            "ts_utc": ts_utc,
            "ts_epoch_ms": ts_epoch_ms,
            "event": fallback_event or "malformed_payload",
            "parse_error": True,
        }

    event = non_empty_str(payload.get("hook_event_name")) or fallback_event or "unknown"

    record: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "ts_utc": ts_utc,
        "ts_epoch_ms": ts_epoch_ms,
        "event": event,
    }

    for field in (
        "conversation_id",
        "session_id",
        "generation_id",
        "parent_conversation_id",
        "child_conversation_id",
        "model",
        "model_id",
        "subagent_model",
        "cursor_version",
        "composer_mode",
        "tool_use_id",
        "parent_tool_call_id",
    ):
        val = non_empty_str(payload.get(field))
        if val is not None:
            record[field] = val

    if event == "sessionStart":
        bg = opt_bool(payload.get("is_background_agent"))
        if bg is not None:
            record["is_background_agent"] = bg

    elif event == "sessionEnd":
        for src, dst, fn in (
            ("duration_ms", "duration_ms", opt_num),
            ("reason", "reason", non_empty_str),
            ("final_status", "final_status", non_empty_str),
            ("is_background_agent", "is_background_agent", opt_bool),
        ):
            val = fn(payload.get(src))
            if val is not None:
                record[dst] = val

    elif event == "beforeSubmitPrompt":
        prompt = payload.get("prompt")
        if isinstance(prompt, str):
            record["prompt_sha256"] = sha256_text(prompt)
            record["prompt_bytes"] = utf8_byte_len(prompt)
        attachments = payload.get("attachments")
        if isinstance(attachments, list):
            record["attachment_count"] = len(attachments)

    elif event == "postToolUse":
        tool_name = non_empty_str(payload.get("tool_name"))
        if tool_name is not None:
            record["tool_name"] = tool_name
        in_bytes = utf8_byte_len(payload.get("tool_input"))
        if in_bytes is not None:
            record["tool_input_bytes"] = in_bytes
        out_bytes = utf8_byte_len(payload.get("tool_output"))
        if out_bytes is not None:
            record["tool_output_bytes"] = out_bytes
        dur = opt_num(payload.get("duration"))
        if dur is None:
            dur = opt_num(payload.get("duration_ms"))
        if dur is not None:
            record["duration_ms"] = dur
        tool_input = payload.get("tool_input")
        if isinstance(tool_input, dict):
            fp = tool_input.get("file_path") or tool_input.get("path")
            if fp is not None:
                record.update(sanitize_file_path(fp, project_root))
        tool_output = payload.get("tool_output")
        if isinstance(tool_output, dict):
            cl = opt_int(tool_output.get("content_length"))
            if cl is not None:
                record["reported_content_length"] = cl

    elif event == "postToolUseFailure":
        tool_name = non_empty_str(payload.get("tool_name"))
        if tool_name is not None:
            record["tool_name"] = tool_name
        in_bytes = utf8_byte_len(payload.get("tool_input"))
        if in_bytes is not None:
            record["tool_input_bytes"] = in_bytes
        err_bytes = utf8_byte_len(payload.get("error_message"))
        if err_bytes is not None:
            record["error_bytes"] = err_bytes
        ft = non_empty_str(payload.get("failure_type"))
        if ft is not None:
            record["failure_type"] = ft
        is_int = opt_bool(payload.get("is_interrupt"))
        if is_int is not None:
            record["is_interrupt"] = is_int
        dur = opt_num(payload.get("duration"))
        if dur is None:
            dur = opt_num(payload.get("duration_ms"))
        if dur is not None:
            record["duration_ms"] = dur

    elif event == "afterMCPExecution":
        for src, dst in (("mcp_server_name", "mcp_server_name"), ("tool_name", "tool_name")):
            val = non_empty_str(payload.get(src))
            if val is not None:
                record[dst] = val
        in_bytes = utf8_byte_len(payload.get("tool_input"))
        if in_bytes is not None:
            record["tool_input_bytes"] = in_bytes
        res_bytes = utf8_byte_len(payload.get("result_json"))
        if res_bytes is not None:
            record["result_bytes"] = res_bytes
        dur = opt_num(payload.get("duration"))
        if dur is None:
            dur = opt_num(payload.get("duration_ms"))
        if dur is not None:
            record["duration_ms"] = dur
        is_err = _extract_mcp_error_flag(payload.get("result_json"))
        if is_err is not None:
            record["is_error"] = is_err

    elif event == "beforeReadFile":
        record.update(sanitize_file_path(payload.get("file_path"), project_root))
        c_bytes = utf8_byte_len(payload.get("content"))
        if c_bytes is not None:
            record["content_bytes"] = c_bytes
        attachments = payload.get("attachments")
        if isinstance(attachments, list):
            record["attachment_count"] = len(attachments)

    elif event == "afterShellExecution":
        cmd_bytes = utf8_byte_len(payload.get("command"))
        if cmd_bytes is not None:
            record["command_bytes"] = cmd_bytes
        out_bytes = utf8_byte_len(payload.get("output"))
        if out_bytes is not None:
            record["output_bytes"] = out_bytes
        dur = opt_num(payload.get("duration"))
        if dur is None:
            dur = opt_num(payload.get("duration_ms"))
        if dur is not None:
            record["duration_ms"] = dur

    elif event == "preCompact":
        for src, fn in (
            ("trigger", non_empty_str),
            ("context_usage_percent", opt_num),
            ("context_tokens", opt_int),
            ("context_window_size", opt_int),
            ("message_count", opt_int),
            ("messages_to_compact", opt_int),
            ("is_first_compaction", opt_bool),
        ):
            val = fn(payload.get(src))
            if val is not None:
                record[src] = val

    elif event == "subagentStart":
        for src, fn in (
            ("subagent_id", non_empty_str),
            ("subagent_type", non_empty_str),
            ("is_parallel_worker", opt_bool),
        ):
            val = fn(payload.get(src))
            if val is not None:
                record[src] = val
        task = payload.get("task")
        if isinstance(task, str):
            record["task_sha256"] = sha256_text(task)
            record["task_bytes"] = utf8_byte_len(task)

    elif event == "subagentStop":
        for src, fn in (
            ("subagent_id", non_empty_str),
            ("subagent_type", non_empty_str),
            ("status", non_empty_str),
            ("duration_ms", opt_num),
        ):
            val = fn(payload.get(src))
            if val is not None:
                record[src] = val
        summary_bytes = utf8_byte_len(payload.get("summary"))
        if summary_bytes is not None:
            record["summary_bytes"] = summary_bytes

    elif event == "stop":
        for src, fn in (
            ("status", non_empty_str),
            ("loop_count", opt_int),
            ("input_tokens", opt_int),
            ("output_tokens", opt_int),
            ("cache_read_tokens", opt_int),
            ("cache_write_tokens", opt_int),
        ):
            val = fn(payload.get(src))
            if val is not None:
                record[src] = val

    elif event == "afterAgentResponse":
        resp_bytes = utf8_byte_len(payload.get("text"))
        if resp_bytes is not None:
            record["response_bytes"] = resp_bytes
        for src in ("input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"):
            val = opt_int(payload.get(src))
            if val is not None:
                record[src] = val

    return record


def append_jsonl(output_path: str, record: dict[str, Any]) -> None:
    parent = os.path.dirname(os.path.abspath(output_path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    line = json.dumps(record, separators=(",", ":"), ensure_ascii=False) + "\n"
    encoded = line.encode("utf-8")
    with open(output_path, "ab") as fh:
        fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
        try:
            fh.write(encoded)
            fh.flush()
        finally:
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(add_help=True)
    parser.add_argument(
        "--output",
        default=os.environ.get("FSSYNC_TELEMETRY_OUTPUT", ".local/agent-telemetry/events.jsonl"),
        help="Append-only JSONL output file path.",
    )
    parser.add_argument(
        "--project-root",
        default=os.getcwd(),
        help="Project root used to compute safe project-relative file paths.",
    )
    parser.add_argument(
        "--event",
        default=None,
        help="Fallback hook event name if hook_event_name is absent from stdin JSON.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(argv if argv is not None else sys.argv[1:])
        raw = sys.stdin.read()
        if raw.strip():
            try:
                payload = json.loads(raw)
            except (TypeError, ValueError):
                payload = None
        else:
            payload = None
        record = build_record(
            payload,
            project_root=args.project_root,
            fallback_event=args.event,
        )
        if payload is None:
            record["raw_bytes"] = len(raw.encode("utf-8", errors="replace"))
        append_jsonl(args.output, record)
    except Exception:
        # Fail-open: never block or alter Cursor agent execution.
        pass
    sys.stdout.write("{}\n")
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
