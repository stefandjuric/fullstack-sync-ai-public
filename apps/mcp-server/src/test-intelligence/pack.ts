/**
 * Deterministic character-budget packing for Test Intelligence MCP payloads.
 * Reuses the same shrink/omit semantics as Living Documentation packing.
 */
import {
  DOCS_CHARACTER_BUDGETS,
  DOCS_DEFAULT_CHARACTER_BUDGET,
  DOCS_MAX_CHARACTER_BUDGET,
  packDocumentationPayload,
  type PackedDocumentationPayload,
} from '../docs/pack.js';

export const TI_CHARACTER_BUDGETS = DOCS_CHARACTER_BUDGETS;
export const TI_DEFAULT_CHARACTER_BUDGET = DOCS_DEFAULT_CHARACTER_BUDGET;
export const TI_MAX_CHARACTER_BUDGET = DOCS_MAX_CHARACTER_BUDGET;

export type PackedTestIntelligencePayload = PackedDocumentationPayload;

export function packTestIntelligencePayload(
  base: Record<string, unknown>,
  options: {
    readonly characterBudget?: number;
    readonly shrinkableArrays?: readonly string[];
    readonly requiredKeys?: readonly string[];
  } = {},
): PackedTestIntelligencePayload {
  return packDocumentationPayload(base, {
    characterBudget: options.characterBudget,
    shrinkableArrays: options.shrinkableArrays,
    requiredKeys:
      options.requiredKeys ??
      ['ok', 'status', 'identity', 'diagnostics', 'freshness', 'analysisLimitations', 'safety'],
  });
}
