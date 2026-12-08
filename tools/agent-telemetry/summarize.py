#!/usr/bin/env python3
"""Offline CLI to summarize passive Cursor agent telemetry JSONL logs."""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from typing import Any

TOKEN_FIELDS = (
    "input_tokens",
    "output_tokens",
    "cache_read_tokens",
    "cache_write_tokens",
)


def load_events(path: str) -> tuple[list[dict[str, Any]], int]:
    events: list[dict[str, Any]] = []
    malformed_lines = 0
    with open(path, "r", encoding="utf-8") as fh:
        for line in fh:
            stripped = line.strip()
            if not stripped:
                continue
            try:
                obj = json.loads(stripped)
            except ValueError:
                malformed_lines += 1
                continue
            if isinstance(obj, dict):
                events.append(obj)
            else:
                malformed_lines += 1
    return events, malformed_lines


def _int_or_none(val: Any) -> int | None:
    if isinstance(val, bool):
        return None
    if isinstance(val, int):
        return val
    return None


def _num_or_none(val: Any) -> int | float | None:
    if isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return val
    return None


def summarize_conversation(conversation_id: str, events: list[dict[str, Any]]) -> dict[str, Any]:
    models: list[str] = []
    model_ids: list[str] = []
    prompt_hashes: list[str] = []
    timestamps: list[int] = []

    # Token deduplication by generation_id (prefer `stop` over `afterAgentResponse`).
    turn_tokens: dict[str, dict[str, int | None]] = {}
    turn_token_source: dict[str, str] = {}
    duplicate_token_events_deduped = 0
    anon_token_idx = 0

    # MCP call tracking deduplicated by tool_use_id.
    mcp_calls_by_key: dict[str, dict[str, Any]] = {}
    anon_mcp_idx = 0

    # File read tracking deduplicated by tool_use_id.
    file_reads_by_key: dict[str, dict[str, Any]] = {}
    anon_read_idx = 0

    # Generic tool observations deduplicated by tool_use_id.
    tool_obs_by_key: dict[str, dict[str, Any]] = {}
    anon_tool_idx = 0
    duplicate_tool_events_deduped = 0

    # Grep calls deduplicated by tool_use_id.
    grep_keys: set[str] = set()
    anon_grep_idx = 0

    # Shell executions deduplicated by tool_use_id.
    shell_keys: set[str] = set()
    anon_shell_idx = 0

    # Session & compaction metadata.
    session_duration_ms: int | float | None = None
    compaction_count = 0
    max_context_tokens: int | None = None
    max_context_usage_percent: int | float | None = None
    subagent_starts = 0
    subagent_stops = 0
    malformed_events = 0

    for ev in events:
        if ev.get("parse_error") is True:
            malformed_events += 1

        ts = _int_or_none(ev.get("ts_epoch_ms"))
        if ts is not None:
            timestamps.append(ts)

        m = ev.get("model")
        if isinstance(m, str) and m and m not in models:
            models.append(m)
        mid = ev.get("model_id")
        if isinstance(mid, str) and mid and mid not in model_ids:
            model_ids.append(mid)

        event_name = ev.get("event")
        tool_use_id = ev.get("tool_use_id")
        has_tuid = isinstance(tool_use_id, str) and tool_use_id != ""

        if event_name == "beforeSubmitPrompt":
            ph = ev.get("prompt_sha256")
            if isinstance(ph, str) and ph and ph not in prompt_hashes:
                prompt_hashes.append(ph)

        elif event_name == "sessionEnd":
            dur = _num_or_none(ev.get("duration_ms"))
            if dur is not None:
                session_duration_ms = dur

        elif event_name == "preCompact":
            compaction_count += 1
            ct = _int_or_none(ev.get("context_tokens"))
            if ct is not None:
                max_context_tokens = ct if max_context_tokens is None else max(max_context_tokens, ct)
            cup = _num_or_none(ev.get("context_usage_percent"))
            if cup is not None:
                max_context_usage_percent = (
                    cup if max_context_usage_percent is None else max(max_context_usage_percent, cup)
                )

        elif event_name == "subagentStart":
            subagent_starts += 1

        elif event_name == "subagentStop":
            subagent_stops += 1

        elif event_name in ("stop", "afterAgentResponse"):
            present = {f: _int_or_none(ev.get(f)) for f in TOKEN_FIELDS}
            if any(v is not None for v in present.values()):
                gen_id = ev.get("generation_id")
                if isinstance(gen_id, str) and gen_id != "":
                    key = f"gen:{gen_id}"
                else:
                    anon_token_idx += 1
                    key = f"anon:{anon_token_idx}"

                if key in turn_tokens:
                    duplicate_token_events_deduped += 1
                    prev_source = turn_token_source[key]
                    # Prefer `stop` over `afterAgentResponse`, filling any missing fields.
                    if event_name == "stop" and prev_source != "stop":
                        merged = {
                            f: present[f] if present[f] is not None else turn_tokens[key][f]
                            for f in TOKEN_FIELDS
                        }
                        turn_tokens[key] = merged
                        turn_token_source[key] = "stop"
                    else:
                        for f in TOKEN_FIELDS:
                            if turn_tokens[key][f] is None and present[f] is not None:
                                turn_tokens[key][f] = present[f]
                else:
                    turn_tokens[key] = present
                    turn_token_source[key] = str(event_name)

        elif event_name == "afterMCPExecution":
            if has_tuid:
                key = f"id:{tool_use_id}"
            else:
                anon_mcp_idx += 1
                key = f"anon_mcp:{anon_mcp_idx}"
            mcp_calls_by_key[key] = {
                "tool_name": ev.get("tool_name"),
                "mcp_server_name": ev.get("mcp_server_name"),
                "result_bytes": _int_or_none(ev.get("result_bytes")),
                "is_error": ev.get("is_error") is True,
            }
            if has_tuid:
                if key in tool_obs_by_key:
                    duplicate_tool_events_deduped += 1
                    if ev.get("is_error") is True:
                        tool_obs_by_key[key]["failed"] = True
                else:
                    tool_obs_by_key[key] = {
                        "tool_name": f"MCP:{ev.get('tool_name', 'unknown')}",
                        "failed": ev.get("is_error") is True,
                    }
            else:
                anon_tool_idx += 1
                tool_obs_by_key[f"anon_tool:{anon_tool_idx}"] = {
                    "tool_name": f"MCP:{ev.get('tool_name', 'unknown')}",
                    "failed": ev.get("is_error") is True,
                }

        elif event_name == "beforeReadFile":
            if has_tuid:
                key = f"id:{tool_use_id}"
            else:
                anon_read_idx += 1
                key = f"anon_read:{anon_read_idx}"
            file_reads_by_key[key] = {
                "file_key": ev.get("file_path_sha256") or ev.get("file_path"),
                "file_path": ev.get("file_path"),
                "bytes": _int_or_none(ev.get("content_bytes")),
            }
            if has_tuid:
                if key in tool_obs_by_key:
                    duplicate_tool_events_deduped += 1
                else:
                    tool_obs_by_key[key] = {"tool_name": "Read", "failed": False}
            else:
                anon_tool_idx += 1
                tool_obs_by_key[f"anon_tool:{anon_tool_idx}"] = {
                    "tool_name": "Read",
                    "failed": False,
                }

        elif event_name == "afterShellExecution":
            if has_tuid:
                skey = f"id:{tool_use_id}"
            else:
                anon_shell_idx += 1
                skey = f"anon_shell:{anon_shell_idx}"
            shell_keys.add(skey)
            if has_tuid:
                if skey in tool_obs_by_key:
                    duplicate_tool_events_deduped += 1
                else:
                    tool_obs_by_key[skey] = {"tool_name": "Shell", "failed": False}
            else:
                anon_tool_idx += 1
                tool_obs_by_key[f"anon_tool:{anon_tool_idx}"] = {
                    "tool_name": "Shell",
                    "failed": False,
                }

        elif event_name in ("postToolUse", "postToolUseFailure"):
            tool_name = ev.get("tool_name") if isinstance(ev.get("tool_name"), str) else "unknown"
            failed = event_name == "postToolUseFailure"
            if has_tuid:
                key = f"id:{tool_use_id}"
                if key in tool_obs_by_key:
                    duplicate_tool_events_deduped += 1
                    if failed:
                        tool_obs_by_key[key]["failed"] = True
                else:
                    tool_obs_by_key[key] = {"tool_name": tool_name, "failed": failed}
            else:
                anon_tool_idx += 1
                tool_obs_by_key[f"anon_tool:{anon_tool_idx}"] = {
                    "tool_name": tool_name,
                    "failed": failed,
                }

            if tool_name.startswith("MCP:"):
                mcp_key = f"id:{tool_use_id}" if has_tuid else f"anon_mcp_post:{anon_tool_idx}"
                if mcp_key not in mcp_calls_by_key:
                    mcp_calls_by_key[mcp_key] = {
                        "tool_name": tool_name[4:],
                        "mcp_server_name": None,
                        "result_bytes": _int_or_none(ev.get("tool_output_bytes")),
                        "is_error": failed,
                    }

            elif tool_name == "Read" and not failed:
                read_key = f"id:{tool_use_id}" if has_tuid else f"anon_read_post:{anon_tool_idx}"
                if read_key not in file_reads_by_key:
                    file_reads_by_key[read_key] = {
                        "file_key": ev.get("file_path_sha256") or ev.get("file_path"),
                        "file_path": ev.get("file_path"),
                        "bytes": _int_or_none(ev.get("reported_content_length")),
                    }

            elif tool_name == "Grep":
                if has_tuid:
                    grep_keys.add(f"id:{tool_use_id}")
                else:
                    anon_grep_idx += 1
                    grep_keys.add(f"anon_grep:{anon_grep_idx}")

    # Aggregate token totals (unavailable/None if no event reported that field).
    token_totals: dict[str, int | None] = {}
    for field in TOKEN_FIELDS:
        vals = [t[field] for t in turn_tokens.values() if t[field] is not None]
        token_totals[field] = sum(vals) if vals else None

    raw_input = token_totals["input_tokens"]
    raw_output = token_totals["output_tokens"]
    raw_cache_read = token_totals["cache_read_tokens"]
    raw_cache_write = token_totals["cache_write_tokens"]

    has_nonzero_cache_write = raw_cache_write is not None and raw_cache_write > 0
    if raw_input is None and raw_output is None and raw_cache_read is None and raw_cache_write is None:
        token_accounting_status = "unavailable"
        uncached_input_tokens: int | None = None
        total_tokens: int | None = None
    elif has_nonzero_cache_write:
        # Nonzero cache-write inclusion in hook input_tokens is unverified against CSV.
        token_accounting_status = "unverified_nonzero_cache_write"
        uncached_input_tokens = None
        total_tokens = None
    else:
        token_accounting_status = "verified"
        if raw_input is not None and raw_cache_read is not None and raw_input >= raw_cache_read:
            uncached_input_tokens = raw_input - raw_cache_read
        elif raw_input is not None and raw_cache_read is None:
            uncached_input_tokens = None
        else:
            uncached_input_tokens = None
            if raw_input is not None and raw_cache_read is not None and raw_input < raw_cache_read:
                token_accounting_status = "anomalous_input_lt_cache_read"

        if (
            token_accounting_status == "verified"
            and raw_input is not None
            and raw_output is not None
        ):
            # Hook input_tokens already includes cache_read_tokens; do not double-count.
            total_tokens = raw_input + raw_output
        else:
            total_tokens = None

    # Aggregate MCP metrics.
    mcp_calls = len(mcp_calls_by_key)
    mcp_bytes_vals = [m["result_bytes"] for m in mcp_calls_by_key.values() if m["result_bytes"] is not None]
    mcp_response_bytes: int | None = sum(mcp_bytes_vals) if mcp_bytes_vals else (0 if mcp_calls == 0 else None)

    # Aggregate file read metrics.
    file_reads = len(file_reads_by_key)
    file_keys = [r["file_key"] for r in file_reads_by_key.values() if r["file_key"]]
    unique_files: int | None = len(set(file_keys)) if file_keys else (0 if file_reads == 0 else None)
    repeated_reads: int | None = (
        file_reads - unique_files if unique_files is not None else None
    )
    read_bytes_vals = [r["bytes"] for r in file_reads_by_key.values() if r["bytes"] is not None]
    file_read_bytes: int | None = sum(read_bytes_vals) if read_bytes_vals else (0 if file_reads == 0 else None)

    # Aggregate observed tool calls & failures.
    observed_tool_calls = len(tool_obs_by_key)
    tool_failures = sum(1 for t in tool_obs_by_key.values() if t["failed"])

    observed_span_ms: int | None = (
        max(timestamps) - min(timestamps) if len(timestamps) >= 2 else None
    )

    return {
        "conversation_id": conversation_id,
        "event_count": len(events),
        "malformed_events": malformed_events,
        "models": models,
        "model_ids": model_ids,
        "prompt_hashes": prompt_hashes,
        "tokens": {
            "input_tokens": raw_input,
            "input_tokens_inclusive": raw_input,
            "uncached_input_tokens": uncached_input_tokens,
            "output_tokens": raw_output,
            "cache_read_tokens": raw_cache_read,
            "cache_write_tokens": raw_cache_write,
            "total_tokens": total_tokens,
            "accounting_status": token_accounting_status,
            "turns_with_token_usage": len(turn_tokens),
            "duplicate_token_events_deduped": duplicate_token_events_deduped,
        },
        "mcp": {
            "calls": mcp_calls,
            "response_bytes": mcp_response_bytes,
            "errors": sum(1 for m in mcp_calls_by_key.values() if m["is_error"]),
        },
        "file_reads": {
            "reads": file_reads,
            "unique_files": unique_files,
            "repeated_reads": repeated_reads,
            "bytes": file_read_bytes,
        },
        "grep_calls": len(grep_keys),
        "glob_calls": None,
        "shell_calls": len(shell_keys),
        "tools": {
            "observed_calls": observed_tool_calls,
            "failures": tool_failures,
            "duplicate_tool_events_deduped": duplicate_tool_events_deduped,
        },
        "model_request_count": None,
        "duration": {
            "session_duration_ms": session_duration_ms,
            "observed_span_ms": observed_span_ms,
        },
        "compaction": {
            "events": compaction_count,
            "max_context_tokens": max_context_tokens,
            "max_context_usage_percent": max_context_usage_percent,
        },
        "subagents": {
            "starts": subagent_starts,
            "stops": subagent_stops,
        },
        "unavailable_metrics": [
            "model_request_count (not exposed on Cursor hook payloads)",
            "glob_calls (Cursor Glob executor does not emit hooks)",
        ],
    }


def summarize_file(path: str, conversation_id: str | None = None) -> dict[str, Any]:
    events, malformed_lines = load_events(path)
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for ev in events:
        cid = ev.get("conversation_id")
        key = cid if isinstance(cid, str) and cid != "" else "<unassigned>"
        grouped[key].append(ev)

    if conversation_id is not None:
        selected = {conversation_id: grouped.get(conversation_id, [])}
    else:
        selected = dict(grouped)

    summaries = [
        summarize_conversation(cid, evs)
        for cid, evs in sorted(selected.items(), key=lambda item: item[0])
    ]
    return {
        "source": path,
        "total_events": len(events),
        "malformed_jsonl_lines": malformed_lines,
        "conversations": summaries,
    }


def _fmt(val: Any) -> str:
    return "unavailable" if val is None else str(val)


def render_markdown(report: dict[str, Any]) -> str:
    lines: list[str] = [
        f"# Agent Telemetry Summary",
        f"",
        f"- Source: `{report['source']}`",
        f"- Total events: {report['total_events']}",
        f"- Malformed JSONL lines: {report['malformed_jsonl_lines']}",
        f"",
    ]
    for conv in report["conversations"]:
        tok = conv["tokens"]
        mcp = conv["mcp"]
        fr = conv["file_reads"]
        tools = conv["tools"]
        dur = conv["duration"]
        comp = conv["compaction"]
        lines.extend(
            [
                f"## Conversation `{conv['conversation_id']}`",
                f"",
                f"| Metric | Value |",
                f"| --- | --- |",
                f"| Model (hook `model`) | {', '.join(conv['models']) if conv['models'] else 'unavailable'} |",
                f"| Model ID (hook `model_id`) | {', '.join(conv['model_ids']) if conv['model_ids'] else 'unavailable'} |",
                f"| Input tokens (inclusive of cache read, raw hook `input_tokens`) | {_fmt(tok['input_tokens_inclusive'])} |",
                f"| Uncached input tokens (derived: `input_tokens - cache_read_tokens`) | {_fmt(tok['uncached_input_tokens'])} |",
                f"| Cache read tokens (raw hook `cache_read_tokens`) | {_fmt(tok['cache_read_tokens'])} |",
                f"| Cache write tokens (raw hook `cache_write_tokens`) | {_fmt(tok['cache_write_tokens'])} |",
                f"| Output tokens (raw hook `output_tokens`) | {_fmt(tok['output_tokens'])} |",
                f"| Total tokens (derived: `input_tokens + output_tokens`) | {_fmt(tok['total_tokens'])} |",
                f"| Token accounting status | {tok['accounting_status']} |",
                f"| Turns with token usage | {tok['turns_with_token_usage']} |",
                f"| Duplicate token events deduped | {tok['duplicate_token_events_deduped']} |",
                f"| MCP calls | {mcp['calls']} |",
                f"| MCP response bytes | {_fmt(mcp['response_bytes'])} |",
                f"| MCP errors | {mcp['errors']} |",
                f"| File reads | {fr['reads']} |",
                f"| Unique files read | {_fmt(fr['unique_files'])} |",
                f"| Repeated file reads | {_fmt(fr['repeated_reads'])} |",
                f"| File read bytes | {_fmt(fr['bytes'])} |",
                f"| Grep calls | {conv['grep_calls']} |",
                f"| Glob calls | {_fmt(conv['glob_calls'])} |",
                f"| Shell calls | {conv['shell_calls']} |",
                f"| Observed tool calls | {tools['observed_calls']} |",
                f"| Tool failures | {tools['failures']} |",
                f"| Duplicate tool events deduped | {tools['duplicate_tool_events_deduped']} |",
                f"| Model request count | {_fmt(conv['model_request_count'])} |",
                f"| Session duration (ms) | {_fmt(dur['session_duration_ms'])} |",
                f"| Observed span (ms) | {_fmt(dur['observed_span_ms'])} |",
                f"| Compaction events | {comp['events']} |",
                f"| Max compaction context tokens | {_fmt(comp['max_context_tokens'])} |",
                f"",
            ]
        )
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Summarize Cursor agent telemetry JSONL logs.")
    parser.add_argument("jsonl_path", help="Path to the telemetry JSONL file.")
    parser.add_argument("--conversation", default=None, help="Filter to one conversation_id.")
    parser.add_argument(
        "--format",
        choices=("markdown", "json"),
        default="markdown",
        help="Output format (default: markdown).",
    )
    args = parser.parse_args(argv)
    report = summarize_file(args.jsonl_path, conversation_id=args.conversation)
    if args.format == "json":
        sys.stdout.write(json.dumps(report, indent=2) + "\n")
    else:
        sys.stdout.write(render_markdown(report) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
