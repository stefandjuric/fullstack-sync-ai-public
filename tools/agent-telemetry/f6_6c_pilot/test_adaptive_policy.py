"""Unit tests for generic adaptive MCP routing policy (F6.6f.2 / F6.6g.1)."""

from __future__ import annotations

import inspect
import unittest
from pathlib import Path

import adaptive_policy
from adaptive_policy import (
    DEFAULT_ADAPTIVE_BUDGET,
    HARD_SPILL_SAFE_CEILING_BYTES,
    RECOMMENDED_MAX_BUDGET,
    audit_adaptive_compliance,
    classify_task_routing,
    evaluate_policy_on_task_suite,
)

REPO_ROOT = Path(__file__).resolve().parents[3]


class AdaptivePolicyTests(unittest.TestCase):
    def test_policy_source_contains_zero_synprivx_benchmark_overfitting_tokens(self) -> None:
        source = inspect.getsource(adaptive_policy).lower()
        forbidden_tokens = (
            "synprivx",
            "usetheme",
            "theme.ts",
            "theme store",
            "homepage discovery",
            "booksummaryrail",
            "pluraliz",
            "admin delete",
            "categories",
            "heldout-",
            "t1_",
            "t2_",
            "t3_",
            "t4_",
            "t5_",
            "t6_",
        )
        for token in forbidden_tokens:
            self.assertNotIn(token, source, f"Benchmark-specific token leaked into policy: {token}")

    def test_unseen_synthetic_domains_route_purely_on_generic_structure(self) -> None:
        # Completely unseen domains (e-commerce, healthcare, SaaS billing, CI dashboard)
        synthetic_suite = [
            {
                "id": "synth_billing_typo",
                "prompt": "Fix a typo in the invoice tooltip text in InvoiceBadge.tsx.",
                "mentionedFiles": ["src/billing/InvoiceBadge.tsx"],
                "isLocalizedEdit": True,
            },
            {
                "id": "synth_sidebar_toggle",
                "prompt": "Explain how the single store in src/ui/sidebarStore.ts persists collapsed state.",
                "mentionedFiles": ["src/ui/sidebarStore.ts"],
            },
            {
                "id": "synth_contract_schema_only",
                "prompt": "What are the required fields and response schema for POST /api/v2/orders?",
            },
            {
                "id": "synth_healthcare_api_impact",
                "prompt": (
                    "Trace PATCH /api/patients/{id}/allergies and DELETE /api/patients/{id}/allergies/{allergyId} "
                    "to all frontend callers, mutations, and query cache invalidation."
                ),
            },
            {
                "id": "synth_ci_multi_module_arch",
                "prompt": "Audit the pipeline status data flow and architecture across runner views and hooks.",
                "mentionedFiles": [
                    "src/ci/PipelinePage.tsx",
                    "src/ci/usePipelineRun.ts",
                    "src/ci/runnerClient.ts",
                    "src/ci/statusCache.ts",
                ],
            },
        ]
        decisions = {r["taskId"]: r for r in evaluate_policy_on_task_suite(synthetic_suite)}

        self.assertEqual(decisions["synth_billing_typo"]["action"], "skip_mcp_native_direct")
        self.assertEqual(decisions["synth_billing_typo"]["recommended_strategy"], "native_direct")
        self.assertEqual(decisions["synth_sidebar_toggle"]["action"], "skip_mcp_native_direct")

        self.assertEqual(decisions["synth_contract_schema_only"]["action"], "invoke_mcp_selective")
        self.assertEqual(
            decisions["synth_contract_schema_only"]["recommended_strategy"],
            "targeted_contract_tool",
        )

        self.assertEqual(decisions["synth_healthcare_api_impact"]["action"], "invoke_mcp_selective")
        self.assertEqual(
            decisions["synth_healthcare_api_impact"]["recommended_strategy"],
            "graph_first_hybrid_context",
        )
        self.assertEqual(
            decisions["synth_healthcare_api_impact"]["recommended_budget"],
            RECOMMENDED_MAX_BUDGET,
        )

        self.assertEqual(decisions["synth_ci_multi_module_arch"]["action"], "invoke_mcp_selective")
        self.assertEqual(
            decisions["synth_ci_multi_module_arch"]["recommended_strategy"],
            "graph_first_hybrid_context",
        )

    def test_six_frozen_f6_6c_tasks_route_as_empirically_intended(self) -> None:
        suite = [
            {
                "id": "T1_categories_contract_impact",
                "prompt": (
                    "Analyze OpenAPI contract impact for GET /api/categories, "
                    "POST /api/categories, and DELETE /api/categories/{id} across frontend mutations and query cache invalidation."
                ),
            },
            {
                "id": "T2_idea_pluralization",
                "prompt": "Fix Serbian pluralization label text for idea count in BookSummaryRail and format helper.",
                "isLocalizedEdit": True,
            },
            {
                "id": "T3_theme_store_negative_control",
                "prompt": "Explain how useTheme in apps/web/src/stores/theme.ts persists light/dark theme.",
                "mentionedFiles": ["apps/web/src/stores/theme.ts"],
            },
            {
                "id": "T4_homepage_discovery",
                "prompt": "Explain the homepage discovery architecture across HomePage, feed queries, and category filtering.",
                "mentionedFiles": [
                    "apps/web/src/features/home/HomePage.tsx",
                    "apps/web/src/components/PublicLayout.tsx",
                    "apps/web/src/api/client.ts",
                ],
            },
            {
                "id": "T5_admin_delete_cache",
                "prompt": "Trace DELETE /api/admin/content/{id} and explain mutation callers and query cache invalidation.",
            },
            {
                "id": "T6_auth_cache_calibration",
                "prompt": "Analyze auth-cache isolation on logout and QueryClient cache invalidation across guards and stores.",
            },
        ]
        decisions = {r["taskId"]: r for r in evaluate_policy_on_task_suite(suite)}

        self.assertEqual(decisions["T2_idea_pluralization"]["action"], "skip_mcp_native_direct")
        self.assertIsNone(decisions["T2_idea_pluralization"]["recommended_budget"])
        self.assertEqual(decisions["T3_theme_store_negative_control"]["action"], "skip_mcp_native_direct")

        for tid in (
            "T1_categories_contract_impact",
            "T4_homepage_discovery",
            "T5_admin_delete_cache",
            "T6_auth_cache_calibration",
        ):
            self.assertEqual(decisions[tid]["action"], "invoke_mcp_selective", tid)
            self.assertLessEqual(decisions[tid]["recommended_budget"], RECOMMENDED_MAX_BUDGET)
            self.assertEqual(decisions[tid]["hard_spill_ceiling"], HARD_SPILL_SAFE_CEILING_BYTES)

        self.assertEqual(decisions["T1_categories_contract_impact"]["preferred_seed_kind"], "operations")
        self.assertEqual(decisions["T1_categories_contract_impact"]["recommended_budget"], RECOMMENDED_MAX_BUDGET)
        self.assertEqual(decisions["T5_admin_delete_cache"]["preferred_seed_kind"], "operations")
        self.assertEqual(decisions["T5_admin_delete_cache"]["recommended_budget"], DEFAULT_ADAPTIVE_BUDGET)

    def test_compliance_audit_distinguishes_redundant_vs_justified_complete_file_reads(self) -> None:
        skip_dec = classify_task_routing(
            "Explain how the single store in src/stores/prefs.ts persists toggle state.",
            mentioned_files=["src/stores/prefs.ts"],
        )
        bad_neg = audit_adaptive_compliance(
            expected_decision=skip_dec,
            mcp_get_task_context_calls=1,
            requested_budgets=[16_000],
            max_mcp_payload_bytes=9_108,
            spilled_payload_count=0,
        )
        self.assertFalse(bad_neg.routing_compliant)
        self.assertFalse(bad_neg.overall_compliant)

        op_dec = classify_task_routing("Trace DELETE /api/admin/content/{id}")
        bad_spill = audit_adaptive_compliance(
            expected_decision=op_dec,
            mcp_get_task_context_calls=1,
            requested_budgets=[48_000],
            max_mcp_payload_bytes=48_025,
            spilled_payload_count=1,
            complete_files_returned_by_mcp=[
                "src/stores/prefs.ts",
                "src/api/client.ts",
                "src/api/stale.ts",
            ],
            native_read_files_after_mcp=[
                "src/stores/prefs.ts",
                "src/api/client.ts",
                "src/api/stale.ts",
            ],
            edited_files=["src/api/client.ts"],
            stale_or_unverified_files=["src/api/stale.ts"],
        )
        self.assertTrue(bad_spill.routing_compliant)
        self.assertFalse(bad_spill.budget_compliant)
        self.assertFalse(bad_spill.spill_free)
        self.assertFalse(bad_spill.read_trust_compliant)
        self.assertEqual(bad_spill.redundant_complete_file_reads, ("src/stores/prefs.ts",))
        self.assertEqual(
            bad_spill.justified_complete_file_reads,
            ("src/api/client.ts", "src/api/stale.ts"),
        )

        good = audit_adaptive_compliance(
            expected_decision=op_dec,
            mcp_get_task_context_calls=1,
            requested_budgets=[16_000],
            max_mcp_payload_bytes=14_500,
            spilled_payload_count=0,
            complete_files_returned_by_mcp=["src/stores/prefs.ts"],
            native_read_files_after_mcp=["src/features/admin/AdminPage.tsx"],
        )
        self.assertTrue(good.overall_compliant)
        self.assertEqual(good.violations, ())

    def test_experimental_adaptive_skill_files_exist_and_encode_spill_ceiling(self) -> None:
        doc_skill = REPO_ROOT / "docs/skills/experimental-adaptive-mcp/SKILL.md"
        arm_d_skill = REPO_ROOT / "tools/agent-telemetry/f6_6c_pilot/skill_arm_d_adaptive.md"
        self.assertTrue(doc_skill.is_file())
        self.assertTrue(arm_d_skill.is_file())
        for p in (doc_skill, arm_d_skill):
            text = p.read_text(encoding="utf-8")
            self.assertIn("36000", text)
            self.assertIn("fileComplete: true", text)
            self.assertIn("SKIP MCP", text)


if __name__ == "__main__":
    unittest.main()
