"""Deterministic adaptive MCP routing policy and compliance evaluator (F6.6f.2 / F6.6g.1).

Zero LLM calls, zero filesystem side effects, zero benchmark task-ID or repository-specific
heuristics. Routes purely on generic software-engineering locality, explicit API operations,
cross-layer/contract/cache signals, and multi-file scope.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass
from typing import Any, Mapping, Sequence

DEFAULT_ADAPTIVE_BUDGET = 16_000
RECOMMENDED_MAX_BUDGET = 24_000
HARD_SPILL_SAFE_CEILING_BYTES = 36_000
# Client-specific observed Cursor CLI inline spill threshold (NOT a universal MCP protocol limit).
OBSERVED_CURSOR_CLI_SPILL_THRESHOLD_BYTES = 40_000
# Backwards-compatible alias for existing tests.
CURSOR_CLI_SPILL_THRESHOLD_BYTES = OBSERVED_CURSOR_CLI_SPILL_THRESHOLD_BYTES

_HTTP_OP_RE = re.compile(
    r"\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(/[^\s`\"',;)]+)",
    re.IGNORECASE,
)

# Strictly generic locality hints (no project-specific file names, symbols, or benchmark IDs).
_LOCALIZED_EDIT_HINTS = (
    "copy change",
    "label text",
    "wording",
    "rename string",
    "typo",
    "format helper",
    "formatting helper",
    "css class",
    "styling only",
    "tooltip text",
    "placeholder text",
    "singular/plural",
    "locale string",
    "single component",
)

_NARROW_MODULE_HINTS = (
    "single store",
    "single hook",
    "single file",
    "local state",
    "state store",
    "toggle",
    "utility function",
    "helper function",
    "persists",
)

_CONTRACT_ONLY_HINTS = (
    "schema definition",
    "request schema",
    "response schema",
    "status codes",
    "required fields",
    "openapi spec",
)

_CROSS_LAYER_HINTS = (
    "openapi",
    "contract",
    "endpoint",
    "invalidation",
    "cache invalidat",
    "queryclient",
    "query cache",
    "mutation",
    "cross-file",
    "cross-layer",
    "dependents",
    "dependency graph",
    "dependencies",
    "callsites",
    "callers",
    "consumers",
    "architecture",
    "data flow",
    "cache isolation",
    "logout",
    "session reset",
)

_LEXICAL_DISCOVERY_HINTS = (
    "across the codebase",
    "where is",
    "find all",
    "ambiguous",
    "discovery",
    "investigate",
    "audit",
    "architecture",
)


@dataclass(frozen=True)
class RoutingDecision:
    action: str  # "skip_mcp_native_direct" | "invoke_mcp_selective"
    recommended_strategy: str  # "native_direct" | "targeted_contract_tool" | "graph_focused_context" | "graph_first_hybrid_context"
    recommended_budget: int | None
    hard_spill_ceiling: int
    preferred_seed_kind: str  # "none" | "operations" | "symbols"
    reason_codes: tuple[str, ...]
    detected_operations: tuple[str, ...]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class ComplianceAudit:
    routing_compliant: bool
    budget_compliant: bool
    spill_free: bool
    read_trust_compliant: bool
    redundant_complete_file_reads: tuple[str, ...]
    justified_complete_file_reads: tuple[str, ...]
    violations: tuple[str, ...]

    @property
    def overall_compliant(self) -> bool:
        return (
            self.routing_compliant
            and self.budget_compliant
            and self.spill_free
            and self.read_trust_compliant
        )

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["overall_compliant"] = self.overall_compliant
        return d


def classify_task_routing(
    prompt: str,
    *,
    explicit_operations: Sequence[str] = (),
    mentioned_files: Sequence[str] = (),
    is_localized_edit: bool = False,
) -> RoutingDecision:
    """Deterministically classifies whether and how a task should invoke MCP.

    Uses only generic locality, explicit API operations, file-count scope, and
    cross-layer/contract/discovery intent signals. Never inspects task IDs or rubrics.
    """
    lower = prompt.lower()
    detected_ops: list[str] = [op.strip() for op in explicit_operations if op.strip()]
    for m in _HTTP_OP_RE.finditer(prompt):
        norm = f"{m.group(1).upper()} {m.group(2)}"
        if norm not in detected_ops:
            detected_ops.append(norm)

    reasons: list[str] = []
    unique_files = sorted({f.strip() for f in mentioned_files if f.strip()})
    has_localized_hint = is_localized_edit or any(h in lower for h in _LOCALIZED_EDIT_HINTS)
    has_narrow_module_hint = any(h in lower for h in _NARROW_MODULE_HINTS)
    has_contract_only_hint = any(h in lower for h in _CONTRACT_ONLY_HINTS)
    cross_hits = [h for h in _CROSS_LAYER_HINTS if h in lower]
    lexical_hits = [h for h in _LEXICAL_DISCOVERY_HINTS if h in lower]

    # Rule 1: Explicit API operations present
    if detected_ops:
        reasons.append("explicit_api_operation_present")
        # Pure contract schema question with no frontend/cache/impact trace -> targeted contract tool
        non_contract_cross = [
            h for h in cross_hits if h not in ("openapi", "contract", "endpoint")
        ]
        if has_contract_only_hint and not non_contract_cross and len(unique_files) == 0:
            reasons.append("contract_schema_lookup_only")
            return RoutingDecision(
                action="invoke_mcp_selective",
                recommended_strategy="targeted_contract_tool",
                recommended_budget=DEFAULT_ADAPTIVE_BUDGET,
                hard_spill_ceiling=HARD_SPILL_SAFE_CEILING_BYTES,
                preferred_seed_kind="operations",
                reason_codes=tuple(reasons),
                detected_operations=tuple(detected_ops),
            )

        use_hybrid = bool(lexical_hits) or len(detected_ops) >= 2
        budget = RECOMMENDED_MAX_BUDGET if len(detected_ops) >= 2 else DEFAULT_ADAPTIVE_BUDGET
        return RoutingDecision(
            action="invoke_mcp_selective",
            recommended_strategy=(
                "graph_first_hybrid_context" if use_hybrid else "graph_focused_context"
            ),
            recommended_budget=budget,
            hard_spill_ceiling=HARD_SPILL_SAFE_CEILING_BYTES,
            preferred_seed_kind="operations",
            reason_codes=tuple(reasons),
            detected_operations=tuple(detected_ops),
        )

    # Rule 2: Localized UI/copy/formatting edit without cross-layer or contract scope -> skip MCP
    if has_localized_hint and not cross_hits and len(unique_files) <= 2:
        reasons.append("localized_edit_skip_mcp")
        return RoutingDecision(
            action="skip_mcp_native_direct",
            recommended_strategy="native_direct",
            recommended_budget=None,
            hard_spill_ceiling=HARD_SPILL_SAFE_CEILING_BYTES,
            preferred_seed_kind="none",
            reason_codes=tuple(reasons),
            detected_operations=(),
        )

    # Rule 3: Narrow single-module comprehension without cross-layer signals -> skip MCP
    if has_narrow_module_hint and not cross_hits and len(unique_files) <= 2:
        reasons.append("narrow_module_scope_skip_mcp")
        return RoutingDecision(
            action="skip_mcp_native_direct",
            recommended_strategy="native_direct",
            recommended_budget=None,
            hard_spill_ceiling=HARD_SPILL_SAFE_CEILING_BYTES,
            preferred_seed_kind="none",
            reason_codes=tuple(reasons),
            detected_operations=(),
        )

    # Rule 4: Cross-layer / multi-file architecture, contract, or cache boundary -> invoke MCP
    if cross_hits or len(unique_files) >= 3:
        if cross_hits:
            reasons.append(f"cross_layer_signals:{','.join(cross_hits[:3])}")
        if len(unique_files) >= 3:
            reasons.append("multi_file_scope_ge_3")
        broad = len(cross_hits) >= 3 or len(unique_files) >= 4
        use_hybrid = bool(lexical_hits) or broad
        return RoutingDecision(
            action="invoke_mcp_selective",
            recommended_strategy=(
                "graph_first_hybrid_context" if use_hybrid else "graph_focused_context"
            ),
            recommended_budget=RECOMMENDED_MAX_BUDGET if broad else DEFAULT_ADAPTIVE_BUDGET,
            hard_spill_ceiling=HARD_SPILL_SAFE_CEILING_BYTES,
            preferred_seed_kind="symbols",
            reason_codes=tuple(reasons),
            detected_operations=(),
        )

    # Default conservative rule: native-first for narrow/unspecified requests
    reasons.append("default_narrow_native_first")
    return RoutingDecision(
        action="skip_mcp_native_direct",
        recommended_strategy="native_direct",
        recommended_budget=None,
        hard_spill_ceiling=HARD_SPILL_SAFE_CEILING_BYTES,
        preferred_seed_kind="none",
        reason_codes=tuple(reasons),
        detected_operations=(),
    )


def audit_adaptive_compliance(
    *,
    expected_decision: RoutingDecision,
    mcp_get_task_context_calls: int,
    requested_budgets: Sequence[int],
    max_mcp_payload_bytes: int,
    spilled_payload_count: int,
    complete_files_returned_by_mcp: Sequence[str] = (),
    native_read_files_after_mcp: Sequence[str] = (),
    edited_files: Sequence[str] = (),
    stale_or_unverified_files: Sequence[str] = (),
) -> ComplianceAudit:
    """Audits observed session telemetry against the adaptive routing policy.

    Explicitly distinguishes unjustified re-reads of verified complete files from
    justified re-reads (files being edited or flagged stale/unverified).
    """
    violations: list[str] = []

    # 1. Routing compliance
    if expected_decision.action == "skip_mcp_native_direct":
        routing_ok = mcp_get_task_context_calls == 0
        if not routing_ok:
            violations.append(
                f"unnecessary_mcp_invocation:expected_skip_but_called_{mcp_get_task_context_calls}"
            )
    else:
        routing_ok = mcp_get_task_context_calls >= 1
        if not routing_ok:
            violations.append("missed_expected_mcp_invocation")

    # 2. Configured response byte budget compliance
    budget_ok = all(b <= HARD_SPILL_SAFE_CEILING_BYTES for b in requested_budgets)
    if not budget_ok:
        bad = [b for b in requested_budgets if b > HARD_SPILL_SAFE_CEILING_BYTES]
        violations.append(f"requested_budget_exceeds_spill_safe_ceiling:{bad}")

    spill_free = (
        spilled_payload_count == 0
        and max_mcp_payload_bytes < OBSERVED_CURSOR_CLI_SPILL_THRESHOLD_BYTES
    )
    if not spill_free:
        violations.append(
            f"mcp_payload_spill_detected:spills={spilled_payload_count},maxBytes={max_mcp_payload_bytes}"
        )

    # 3. Read-trust compliance: distinguish redundant vs justified re-reads
    complete_set = set(complete_files_returned_by_mcp)
    justified_set = set(edited_files) | set(stale_or_unverified_files)
    redundant = tuple(
        sorted(
            {
                fp
                for fp in native_read_files_after_mcp
                if fp in complete_set and fp not in justified_set
            }
        )
    )
    justified = tuple(
        sorted(
            {
                fp
                for fp in native_read_files_after_mcp
                if fp in complete_set and fp in justified_set
            }
        )
    )
    read_trust_ok = len(redundant) == 0
    if not read_trust_ok:
        violations.append(f"redundant_read_of_complete_files:{','.join(redundant)}")

    return ComplianceAudit(
        routing_compliant=routing_ok,
        budget_compliant=budget_ok,
        spill_free=spill_free,
        read_trust_compliant=read_trust_ok,
        redundant_complete_file_reads=redundant,
        justified_complete_file_reads=justified,
        violations=tuple(violations),
    )


def evaluate_policy_on_task_suite(
    tasks: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    """Deterministic batch evaluation of routing decisions across a task suite."""
    out: list[dict[str, Any]] = []
    for task in tasks:
        decision = classify_task_routing(
            str(task.get("prompt", "")),
            explicit_operations=task.get("explicitOperations", ()),
            mentioned_files=task.get("mentionedFiles", ()),
            is_localized_edit=bool(task.get("isLocalizedEdit", False)),
        )
        out.append({"taskId": task.get("id", "unknown"), **decision.to_dict()})
    return out
