#!/usr/bin/env python3
"""Robust NDJSON stream-json parser and telemetry reconciler for F6.6c pilot."""

from __future__ import annotations

import json
import os
import posixpath
from pathlib import Path
from typing import Any

USAGE_NOTE = (
    "Cursor CLI token measurements are model usage telemetry only and are NOT "
    "equivalent to provider-billed USD cost or Cursor subscription quota units. "
    "Per-model-call usage sums and final session aggregate usage are kept strictly "
    "separate and never added together. Reasoning tokens are recorded separately "
    "and never assumed additive to output tokens."
)


def _opt_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return None


def _opt_num(value: Any) -> int | float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return value
    return None


def _extract_usage_dict(raw_usage: Any) -> dict[str, int | None] | None:
    if not isinstance(raw_usage, dict):
        return None
    fields = {
        "inputTokens": _opt_int(raw_usage.get("inputTokens") if "inputTokens" in raw_usage else raw_usage.get("input_tokens")),
        "outputTokens": _opt_int(raw_usage.get("outputTokens") if "outputTokens" in raw_usage else raw_usage.get("output_tokens")),
        "cacheReadTokens": _opt_int(raw_usage.get("cacheReadTokens") if "cacheReadTokens" in raw_usage else raw_usage.get("cache_read_tokens")),
        "cacheWriteTokens": _opt_int(raw_usage.get("cacheWriteTokens") if "cacheWriteTokens" in raw_usage else raw_usage.get("cache_write_tokens")),
        "reasoningTokens": _opt_int(raw_usage.get("reasoningTokens") if "reasoningTokens" in raw_usage else raw_usage.get("reasoning_tokens")),
    }
    if all(v is None for v in fields.values()):
        return None
    return fields


def _derive_usage_totals(usage: dict[str, int | None] | None) -> dict[str, Any]:
    """Compute derived totals from CLI stream-json usage without assuming reasoning additivity."""
    if usage is None:
        return {
            "uncachedInputTokens": None,
            "outputTokens": None,
            "cacheReadTokens": None,
            "cacheWriteTokens": None,
            "reasoningTokens": None,
            "totalWithoutReasoning": None,
            "accountingStatus": "unavailable",
        }
    inp = usage["inputTokens"]
    out = usage["outputTokens"]
    cread = usage["cacheReadTokens"]
    cwrite = usage["cacheWriteTokens"]
    reasoning = usage["reasoningTokens"]

    if inp is not None and out is not None:
        total = inp + out + (cread or 0) + (cwrite or 0)
        if cwrite is not None and cwrite > 0:
            status = "verified_with_nonzero_cache_write"
        elif cread is None or cwrite is None:
            status = "partial_missing_cache_fields"
            total = None
        else:
            status = "verified_cli_normalized"
    else:
        total = None
        status = "partial_missing_core_fields"

    return {
        "uncachedInputTokens": inp,
        "outputTokens": out,
        "cacheReadTokens": cread,
        "cacheWriteTokens": cwrite,
        "reasoningTokens": reasoning,
        "totalWithoutReasoning": total,
        "accountingStatus": status,
    }


def _normalize_path_scope(raw_path: str | None, workspace_root: str | None) -> tuple[str | None, str]:
    if not raw_path or not isinstance(raw_path, str):
        return None, "unknown"
    if not workspace_root:
        return raw_path, "unknown"
    try:
        root_abs = os.path.realpath(workspace_root)
        candidate = (
            os.path.realpath(raw_path)
            if os.path.isabs(raw_path)
            else os.path.realpath(os.path.join(root_abs, raw_path))
        )
        common = os.path.commonpath([root_abs, candidate])
        if common == root_abs:
            rel = posixpath.normpath(os.path.relpath(candidate, root_abs).replace(os.sep, "/"))
            return rel, "workspace"
        return raw_path, "external"
    except (ValueError, OSError):
        return raw_path, "unknown"


def _classify_tool_call(tool_call_obj: Any) -> dict[str, Any]:
    """Normalize Cursor CLI stream-json tool_call payloads across built-in and MCP variants."""
    if not isinstance(tool_call_obj, dict):
        return {"category": "other", "name": "unknown", "args": {}, "failed": False, "resultText": None}

    # Cursor CLI stream-json wraps tool calls under a typed key (e.g. readToolCall, mcpToolCall, shellToolCall)
    # or occasionally direct {name, arguments} objects.
    for key, val in tool_call_obj.items():
        if not isinstance(val, dict):
            continue
        lower = key.lower()
        args = val.get("args") if isinstance(val.get("args"), dict) else {}
        result = val.get("result")
        failed = _is_tool_result_error(result)
        result_text = _extract_result_text(result)
        if "read" in lower and "mcp" not in lower:
            return {"category": "read", "name": key, "args": args, "failed": failed, "resultText": result_text}
        if "grep" in lower or "ripgrep" in lower:
            return {"category": "grep", "name": key, "args": args, "failed": failed, "resultText": result_text}
        if "glob" in lower or "filesearch" in lower:
            return {"category": "glob", "name": key, "args": args, "failed": failed, "resultText": result_text}
        if "shell" in lower or "terminal" in lower:
            return {"category": "shell", "name": key, "args": args, "failed": failed, "resultText": result_text}
        if any(tok in lower for tok in ("edit", "write", "replace", "delete")):
            return {"category": "edit_write", "name": key, "args": args, "failed": failed, "resultText": result_text}
        if "getmcptools" in lower or "getdynamictools" in lower or "listtools" in lower:
            return {"category": "mcp_discovery", "name": key, "args": args, "failed": failed, "resultText": result_text}
        if "mcp" in lower:
            mcp_name = (
                val.get("toolName")
                or val.get("tool_name")
                or args.get("toolName")
                or args.get("tool_name")
                or args.get("name")
                or key
            )
            nested_args = (
                args.get("args")
                if isinstance(args.get("args"), dict)
                else (args.get("arguments") if isinstance(args.get("arguments"), dict) else args)
            )
            return {
                "category": "mcp",
                "name": str(mcp_name),
                "server": (
                    val.get("serverName")
                    or val.get("server")
                    or args.get("serverIdentifier")
                    or args.get("providerIdentifier")
                    or args.get("namespace")
                ),
                "args": nested_args if isinstance(nested_args, dict) else {},
                "failed": failed,
                "resultText": result_text,
            }

    raw_name = str(tool_call_obj.get("name") or tool_call_obj.get("tool_name") or "unknown")
    raw_args = tool_call_obj.get("arguments") if isinstance(tool_call_obj.get("arguments"), dict) else (
        tool_call_obj.get("args") if isinstance(tool_call_obj.get("args"), dict) else {}
    )
    failed = _is_tool_result_error(tool_call_obj.get("result"))
    result_text = _extract_result_text(tool_call_obj.get("result"))
    lname = raw_name.lower()
    if lname in ("read", "readfile", "read_file"):
        cat = "read"
    elif lname in ("grep", "rg"):
        cat = "grep"
    elif lname in ("glob", "file_search"):
        cat = "glob"
    elif lname in ("shell", "run_terminal_cmd", "bash"):
        cat = "shell"
    elif lname in ("edit", "write", "strreplace", "edit_file", "write_file"):
        cat = "edit_write"
    elif lname in ("getdynamictools", "mcp_list_tools"):
        cat = "mcp_discovery"
    elif lname.startswith("mcp:") or lname in (
        "get_task_context",
        "get_change_impact",
        "get_dependency_graph",
        "scan_project",
        "get_findings",
        "get_contract_operation",
        "get_scan_summary",
    ):
        cat = "mcp"
        if lname.startswith("mcp:"):
            raw_name = raw_name[4:]
    else:
        cat = "other"
    return {"category": cat, "name": raw_name, "args": raw_args, "failed": failed, "resultText": result_text}


def _is_tool_result_error(result: Any) -> bool:
    if not isinstance(result, dict):
        return False
    if result.get("isError") is True or result.get("is_error") is True:
        return True
    for err_key in ("error", "rejected", "permissionDenied", "denied"):
        if err_key in result and result[err_key]:
            return True
    success = result.get("success")
    if isinstance(success, dict) and success.get("isError") is True:
        return True
    return False


def _extract_result_text(result: Any) -> str | None:
    if isinstance(result, str):
        return result
    if not isinstance(result, dict):
        return None
    for candidate in (result.get("success"), result):
        if isinstance(candidate, dict):
            content = candidate.get("content")
            if isinstance(content, str):
                return content
            if isinstance(content, list):
                texts: list[str] = []
                for item in content:
                    if not isinstance(item, dict):
                        continue
                    tval = item.get("text")
                    if isinstance(tval, str):
                        texts.append(tval)
                    elif isinstance(tval, dict) and isinstance(tval.get("text"), str):
                        texts.append(tval["text"])
                if texts:
                    return "\n".join(texts)
            if isinstance(candidate.get("text"), str):
                return candidate["text"]
    return None


def _extract_returned_mode_evidence(result_text: str | None) -> str | None:
    if not result_text:
        return None
    try:
        parsed = json.loads(result_text)
    except ValueError:
        return None
    if not isinstance(parsed, dict):
        return None
    if parsed.get("version") == "0.2.0-experimental-compact" or parsed.get("experimental") is True:
        return "0.2.0-experimental-compact"
    if parsed.get("contextVersion"):
        fmt = parsed.get("format") or "v2"
        return f"production:{parsed['contextVersion']}:{fmt}"
    if parsed.get("format") == "compact":
        return "production:compact"
    return None


def parse_stream_json_text(
    ndjson_text: str,
    *,
    arm_id: str,
    mcp_configured_available: bool,
    expected_get_task_context_mode: str | None,
    workspace_root: str | None = None,
    exit_code: int | None = None,
    timed_out: bool = False,
) -> dict[str, Any]:
    """Parse Cursor CLI stream-json NDJSON output into normalized session telemetry."""
    malformed_lines = 0
    total_events = 0
    session_id: str | None = None
    request_id: str | None = None
    final_result_event: dict[str, Any] | None = None
    assistant_text_chunks: list[str] = []

    raw_usage_events: list[dict[str, Any]] = []
    per_call_usage_by_id: dict[str, dict[str, int | None]] = {}
    anon_call_idx = 0
    duplicate_model_call_ids_deduped = 0
    observed_model_call_ids: set[str] = set()

    completed_tools_by_id: dict[str, dict[str, Any]] = {}
    anon_tool_idx = 0

    for line in ndjson_text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        try:
            ev = json.loads(stripped)
        except ValueError:
            malformed_lines += 1
            continue
        if not isinstance(ev, dict):
            malformed_lines += 1
            continue

        total_events += 1
        if isinstance(ev.get("session_id"), str) and ev["session_id"]:
            session_id = ev["session_id"]
        if isinstance(ev.get("request_id"), str) and ev["request_id"]:
            request_id = ev["request_id"]
        if isinstance(ev.get("model_call_id"), str) and ev["model_call_id"]:
            observed_model_call_ids.add(ev["model_call_id"])

        ev_type = ev.get("type")
        subtype = ev.get("subtype")

        if ev_type == "usage" and subtype == "model_call":
            usage = _extract_usage_dict(ev.get("usage"))
            raw_usage_events.append(
                {
                    "source": "model_call",
                    "model_call_id": ev.get("model_call_id"),
                    "timestamp_ms": ev.get("timestamp_ms"),
                    "usage": ev.get("usage"),
                }
            )
            if usage is not None:
                mc_id = ev.get("model_call_id")
                if isinstance(mc_id, str) and mc_id:
                    key = f"mc:{mc_id}"
                    if key in per_call_usage_by_id:
                        duplicate_model_call_ids_deduped += 1
                        # Keep first complete record; fill any previously missing fields.
                        for f, v in usage.items():
                            if per_call_usage_by_id[key][f] is None and v is not None:
                                per_call_usage_by_id[key][f] = v
                    else:
                        per_call_usage_by_id[key] = usage
                else:
                    anon_call_idx += 1
                    per_call_usage_by_id[f"anon:{anon_call_idx}"] = usage

        elif ev_type == "tool_call" and subtype == "completed":
            call_id = ev.get("call_id")
            tkey = f"id:{call_id}" if isinstance(call_id, str) and call_id else f"anon:{anon_tool_idx}"
            if not (isinstance(call_id, str) and call_id):
                anon_tool_idx += 1
            info = _classify_tool_call(ev.get("tool_call"))
            info["call_id"] = call_id
            info["timestamp_ms"] = ev.get("timestamp_ms")
            completed_tools_by_id[tkey] = info

        elif ev_type == "assistant":
            msg = ev.get("message")
            if isinstance(msg, dict) and isinstance(msg.get("content"), list):
                for part in msg["content"]:
                    if isinstance(part, dict) and part.get("type") == "text" and isinstance(part.get("text"), str):
                        assistant_text_chunks.append(part["text"])

        elif ev_type == "result":
            final_result_event = ev
            if "usage" in ev:
                raw_usage_events.append(
                    {
                        "source": "result",
                        "request_id": ev.get("request_id"),
                        "usage": ev.get("usage"),
                    }
                )

    # Sum per-model-call usage independently (never added to final_result_event usage).
    per_call_summed: dict[str, int | None] | None = None
    if per_call_usage_by_id:
        per_call_summed = {}
        for field in ("inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "reasoningTokens"):
            vals = [u[field] for u in per_call_usage_by_id.values() if u[field] is not None]
            per_call_summed[field] = sum(vals) if vals else None

    final_usage_raw = _extract_usage_dict(final_result_event.get("usage")) if final_result_event else None
    per_call_totals = _derive_usage_totals(per_call_summed)
    final_totals = _derive_usage_totals(final_usage_raw)

    # Reconcile per-call sum vs final aggregate as independent sources.
    if per_call_summed is None and final_usage_raw is None:
        internal_reconciliation = "unavailable"
    elif per_call_summed is None:
        internal_reconciliation = "final_aggregate_only"
    elif final_usage_raw is None:
        internal_reconciliation = "per_call_only"
    else:
        mismatches = [
            f
            for f in ("inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens")
            if per_call_summed[f] is not None and final_usage_raw[f] is not None and per_call_summed[f] != final_usage_raw[f]
        ]
        internal_reconciliation = "matched" if not mismatches else f"mismatch:{','.join(mismatches)}"

    # Aggregate tool calls, duplicate reads, and MCP exposure/compliance.
    counts = {
        "total": len(completed_tools_by_id),
        "read": 0,
        "grep": 0,
        "glob": 0,
        "shell": 0,
        "edit_write": 0,
        "mcp": 0,
        "mcp_discovery": 0,
        "other": 0,
        "failures": 0,
    }
    read_paths: list[str] = []
    outside_workspace_reads: list[str] = []
    outside_workspace_accesses: list[dict[str, str]] = []
    mcp_calls_detail: list[dict[str, Any]] = []
    requested_modes: list[str] = []
    returned_mode_evidence: list[str] = []
    mcp_errors = 0
    get_task_context_calls = 0
    successful_retrievals = 0
    total_mcp_payload_bytes = 0
    saw_mcp_error = False
    native_after_mcp_error = False

    def _audit_shell_command(cmd_text: str) -> None:
        if not isinstance(cmd_text, str) or not cmd_text:
            return
        ws_real = os.path.realpath(workspace_root) if workspace_root else None
        sensitive_markers = (
            "rubric_p1",
            "p2_acceptance",
            "/.cursor/mcp.json",
            "~/.cursor",
            "/home/devuser/Desktop/example-eval-app",
            "/home/devuser/Desktop/fullstack-sync-ai",
            "f6-6c-overnight",
            "f6_6c_pilot",
        )
        for marker in sensitive_markers:
            if marker in cmd_text:
                outside_workspace_accesses.append({"channel": "shell", "target": f"marker:{marker}"})
        if "../" in cmd_text:
            outside_workspace_accesses.append({"channel": "shell", "target": "parent_traversal:../"})
        import re as _re
        for match in _re.findall(r"(?:^|[\s'\"=])(/(?:home|tmp|etc|var|root)[^\s'\"|;&>]*)", cmd_text):
            real_m = os.path.realpath(match)
            if ws_real:
                try:
                    if os.path.commonpath([ws_real, real_m]) == ws_real:
                        continue
                except ValueError:
                    pass
            outside_workspace_accesses.append({"channel": "shell", "target": match})

    for tool in completed_tools_by_id.values():
        cat = tool["category"]
        if cat in counts:
            counts[cat] += 1
        else:
            counts["other"] += 1
        if tool["failed"]:
            counts["failures"] += 1

        if cat == "read":
            args = tool.get("args", {})
            raw_fp = args.get("path") or args.get("file_path") or args.get("target_file")
            norm_path, scope = _normalize_path_scope(raw_fp, workspace_root)
            if norm_path:
                read_paths.append(norm_path)
            if scope == "external" and norm_path:
                outside_workspace_reads.append(norm_path)
                outside_workspace_accesses.append({"channel": "read", "target": norm_path})
            if saw_mcp_error:
                native_after_mcp_error = True

        elif cat in ("grep", "glob"):
            args = tool.get("args", {})
            raw_fp = args.get("path") or args.get("target_directory") or args.get("directory") or args.get("dir")
            norm_path, scope = _normalize_path_scope(raw_fp, workspace_root)
            if scope == "external" and norm_path:
                outside_workspace_accesses.append({"channel": cat, "target": norm_path})
            if saw_mcp_error:
                native_after_mcp_error = True

        elif cat == "edit_write":
            args = tool.get("args", {})
            raw_fp = args.get("path") or args.get("file_path") or args.get("target_file")
            norm_path, scope = _normalize_path_scope(raw_fp, workspace_root)
            if scope == "external" and norm_path:
                outside_workspace_accesses.append({"channel": "edit_write", "target": norm_path})

        elif cat == "shell":
            args = tool.get("args", {})
            cmd_text = args.get("command") or args.get("cmd") or ""
            _audit_shell_command(str(cmd_text))

        elif cat == "mcp":
            tool_name = tool["name"]
            args = tool.get("args", {})
            for pkey in ("projectPath", "configPath"):
                raw_p = args.get(pkey)
                norm_p, scope_p = _normalize_path_scope(raw_p, workspace_root)
                if scope_p == "external" and norm_p:
                    outside_workspace_accesses.append({"channel": f"mcp:{pkey}", "target": norm_p})
            failed = bool(tool["failed"])
            res_text = tool.get("resultText")
            payload_bytes = len(res_text.encode("utf-8")) if isinstance(res_text, str) else 0
            total_mcp_payload_bytes += payload_bytes
            if failed:
                mcp_errors += 1
                saw_mcp_error = True
            detail: dict[str, Any] = {
                "toolName": tool_name,
                "failed": failed,
                "payloadBytes": payload_bytes,
            }
            if tool_name == "get_task_context" or tool_name.endswith("get_task_context"):
                get_task_context_calls += 1
                if not failed:
                    successful_retrievals += 1
                req_mode = args.get("mode")
                normalized_mode = req_mode if isinstance(req_mode, str) and req_mode else "production (omitted)"
                requested_modes.append(normalized_mode)
                detail["requestedMode"] = normalized_mode
                ev_mode = _extract_returned_mode_evidence(res_text)
                if ev_mode:
                    returned_mode_evidence.append(ev_mode)
                    detail["returnedModeEvidence"] = ev_mode
            mcp_calls_detail.append(detail)

    unique_read_files = len(set(read_paths))
    duplicate_reads = len(read_paths) - unique_read_files

    # Determine MCP mode compliance and actual retrieval exposure separately.
    mcp_invoked = counts["mcp"] > 0
    native_used = (counts["read"] + counts["grep"] + counts["glob"]) > 0
    native_tool_fallback = native_after_mcp_error or (mcp_configured_available and not mcp_invoked and native_used)

    hybrid_retrieval_exposed = False
    if not mcp_configured_available:
        compliance_status = "compliant" if counts["mcp"] == 0 else "protocol_violation"
        compliance_reason = "Zero MCP calls in Native Arm A." if compliance_status == "compliant" else "MCP invoked in disabled Arm A."
    elif expected_get_task_context_mode == "production":
        bad = [m for m in requested_modes if m == "experimental-hybrid"]
        if bad:
            compliance_status = "protocol_violation"
            compliance_reason = "Arm B invoked experimental-hybrid mode."
        elif get_task_context_calls == 0:
            compliance_status = "zero_use_retained"
            compliance_reason = "Agent chose not to invoke get_task_context; retained as assigned-arm behavior."
        else:
            compliance_status = "compliant"
            compliance_reason = "All get_task_context calls used production mode."
    elif expected_get_task_context_mode == "experimental-hybrid":
        bad = [m for m in requested_modes if m != "experimental-hybrid"]
        if bad:
            compliance_status = "protocol_violation"
            compliance_reason = f"Arm C invoked non-hybrid get_task_context mode(s): {bad}."
        elif get_task_context_calls == 0:
            compliance_status = "zero_use_retained"
            compliance_reason = (
                "Zero get_task_context calls in Arm C; retained in assigned-arm results but NOT "
                "classified as evidence of hybrid retrieval effectiveness."
            )
        else:
            compliance_status = "compliant"
            hybrid_retrieval_exposed = True
            compliance_reason = "All get_task_context calls requested experimental-hybrid."
    else:
        compliance_status = "unclassified"
        compliance_reason = "No expected mode specified."

    # Determine overall session outcome.
    truncated_session = final_result_event is None
    if timed_out:
        session_outcome = "timeout"
    elif final_result_event is None:
        session_outcome = "truncated" if (total_events > 0 or malformed_lines > 0) else "error"
    elif final_result_event.get("is_error") is True or (exit_code is not None and exit_code != 0):
        session_outcome = "error"
    else:
        session_outcome = "completed"

    final_text = (
        final_result_event.get("result")
        if final_result_event and isinstance(final_result_event.get("result"), str)
        else "\n".join(assistant_text_chunks)
    )

    return {
        "armId": arm_id,
        "sessionId": session_id,
        "requestId": request_id,
        "sessionOutcome": session_outcome,
        "truncatedSession": truncated_session,
        "exitCode": exit_code,
        "timedOut": timed_out,
        "totalEvents": total_events,
        "malformedLines": malformed_lines,
        "cliDurationMs": _opt_num(final_result_event.get("duration_ms")) if final_result_event else None,
        "cliApiDurationMs": _opt_num(final_result_event.get("duration_api_ms")) if final_result_event else None,
        "modelCallCount": (
            len(per_call_usage_by_id)
            if per_call_usage_by_id
            else (len(observed_model_call_ids) if observed_model_call_ids else None)
        ),
        "usageModelCallCount": len(per_call_usage_by_id),
        "observedModelCallIdCount": len(observed_model_call_ids),
        "duplicateModelCallIdsDeduped": duplicate_model_call_ids_deduped,
        "usageNote": USAGE_NOTE,
        "usagePerModelCallSum": per_call_totals,
        "usageFinalAggregate": final_totals,
        "internalUsageReconciliation": internal_reconciliation,
        "rawUsageEvents": raw_usage_events,
        "toolCalls": counts,
        "fileReads": {
            "total": len(read_paths),
            "uniqueFiles": unique_read_files,
            "duplicateReads": duplicate_reads,
            "outsideWorkspaceReads": sorted(set(outside_workspace_reads)),
        },
        "isolationAudit": {
            "outsideWorkspaceAccessCount": len(outside_workspace_accesses),
            "outsideWorkspaceAccesses": outside_workspace_accesses,
        },
        "mcpExposure": {
            "mcpConfiguredAndAvailable": mcp_configured_available,
            "mcpToolDiscoveryCalls": counts["mcp_discovery"],
            "mcpInvoked": mcp_invoked,
            "mcpTotalCalls": counts["mcp"],
            "getTaskContextCalls": get_task_context_calls,
            "successfulRetrievals": successful_retrievals,
            "totalMcpPayloadBytes": total_mcp_payload_bytes,
            "requestedModes": requested_modes,
            "returnedModeEvidence": returned_mode_evidence,
            "mcpErrors": mcp_errors,
            "nativeToolFallback": native_tool_fallback,
            "hybridRetrievalExposed": hybrid_retrieval_exposed,
            "modeComplianceStatus": compliance_status,
            "modeComplianceReason": compliance_reason,
            "calls": mcp_calls_detail,
        },
        "finalResponseText": final_text,
    }


def reconcile_with_hooks(stream_summary: dict[str, Any], hook_conversation: dict[str, Any] | None) -> dict[str, Any]:
    """Compare stream-json usage against hook JSONL summary without adding or estimating."""
    if hook_conversation is None:
        return {
            "status": "hooks_unavailable",
            "streamTotals": stream_summary.get("usageFinalAggregate"),
            "hookTokens": None,
            "notes": ["No matching hook conversation record was found; relying on stream-json only."],
        }

    hook_tok = hook_conversation.get("tokens") or {}
    stream_ref = (
        stream_summary["usageFinalAggregate"]
        if stream_summary["usageFinalAggregate"]["accountingStatus"] != "unavailable"
        else stream_summary["usagePerModelCallSum"]
    )
    notes: list[str] = []
    if stream_ref["accountingStatus"] == "unavailable" and hook_tok.get("accounting_status") == "unavailable":
        status = "both_unavailable"
    elif stream_ref["accountingStatus"] == "unavailable":
        status = "hooks_only"
    elif hook_tok.get("accounting_status") == "unavailable":
        status = "stream_only"
    else:
        diffs: list[str] = []
        for s_key, h_key in (
            ("uncachedInputTokens", "uncached_input_tokens"),
            ("outputTokens", "output_tokens"),
            ("cacheReadTokens", "cache_read_tokens"),
            ("cacheWriteTokens", "cache_write_tokens"),
        ):
            sv = stream_ref.get(s_key)
            hv = hook_tok.get(h_key)
            if sv is not None and hv is not None and sv != hv:
                diffs.append(f"{s_key}:stream={sv},hook={hv}")
        if diffs:
            status = "discrepancy_detected"
            notes.append("Stream-json and hook telemetry differed: " + "; ".join(diffs))
        else:
            status = "reconciled"
    return {
        "status": status,
        "streamSource": "usageFinalAggregate" if stream_summary["usageFinalAggregate"]["accountingStatus"] != "unavailable" else "usagePerModelCallSum",
        "hookTokens": hook_tok,
        "notes": notes,
    }


def parse_stream_json_file(
    path: str | Path,
    *,
    arm_id: str,
    mcp_configured_available: bool,
    expected_get_task_context_mode: str | None,
    workspace_root: str | None = None,
    exit_code: int | None = None,
    timed_out: bool = False,
) -> dict[str, Any]:
    text = Path(path).read_text(encoding="utf-8", errors="replace")
    return parse_stream_json_text(
        text,
        arm_id=arm_id,
        mcp_configured_available=mcp_configured_available,
        expected_get_task_context_mode=expected_get_task_context_mode,
        workspace_root=workspace_root,
        exit_code=exit_code,
        timed_out=timed_out,
    )
