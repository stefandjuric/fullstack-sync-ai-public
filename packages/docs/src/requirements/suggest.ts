import type {
  ApprovedRequirement,
  DocumentationSnapshot,
  RequirementAssociationRecord,
} from '../types.js';
import { addRequirementAssociation, type RequirementStore } from './lifecycle.js';

export interface RequirementAssociationSuggestion {
  readonly targetId: string;
  readonly kind: RequirementAssociationRecord['kind'];
  readonly confidence: RequirementAssociationRecord['confidence'];
  readonly reasons: readonly string[];
}

/**
 * Bounded deterministic suggestions — never auto-approved.
 * Natural-language token overlap may suggest only; it cannot establish equivalence or satisfaction.
 */
export function suggestRequirementAssociations(
  requirement: ApprovedRequirement,
  snapshot: DocumentationSnapshot,
): RequirementAssociationSuggestion[] {
  const suggestions: RequirementAssociationSuggestion[] = [];
  const text = normalize(
    [
      requirement.statement,
      requirement.title ?? '',
      requirement.expectedBehavior ?? '',
      requirement.rejectedBehavior ?? '',
      ...requirement.acceptanceCriteria,
    ].join(' '),
  );
  const tokens = tokenize(text);

  for (const feature of snapshot.features) {
    const reasons: string[] = [];
    if (requirement.featureIds.includes(feature.id)) {
      reasons.push('Explicit requirement.featureIds reference.');
    }
    for (const op of feature.apiOperations ?? []) {
      if (text.includes(normalize(op)) || text.includes(normalize(op.replace(/\{[^}]+\}/g, '')))) {
        reasons.push(`Mentions API operation ${op}.`);
      }
    }
    for (const ep of feature.entryPoints ?? []) {
      if (text.includes(normalize(ep))) reasons.push(`Mentions entry point ${ep}.`);
    }
    const nameTokens = tokenize(feature.name);
    const overlap = [...nameTokens].filter((t) => tokens.has(t));
    if (overlap.length >= 2) {
      reasons.push(`Lexical token overlap with feature name (${overlap.join(', ')}).`);
    }
    if (reasons.length > 0) {
      suggestions.push({
        targetId: feature.id,
        kind: 'requirement-feature',
        confidence: reasons.some((r) => /Explicit|API operation/.test(r)) ? 'high' : 'low',
        reasons,
      });
    }
  }

  for (const rule of snapshot.businessRules) {
    const reasons: string[] = [];
    if (requirement.businessRuleIds.includes(rule.id)) {
      reasons.push('Explicit requirement.businessRuleIds reference.');
    }
    const ruleTokens = tokenize(rule.description);
    const overlap = [...ruleTokens].filter((t) => tokens.has(t) && t.length > 4);
    if (overlap.length >= 2) {
      reasons.push(`Lexical overlap with rule description (${overlap.slice(0, 4).join(', ')}).`);
    }
    const condition = rule.condition;
    if (
      condition &&
      condition.kind !== 'opaque' &&
      requirement.structuredAcceptance?.some(
        (c) =>
          c.kind === condition.kind &&
          c.subject === condition.subject &&
          c.value === condition.value,
      )
    ) {
      reasons.push('Structured acceptance condition compatible with observed rule condition.');
    }
    if (reasons.length > 0) {
      suggestions.push({
        targetId: rule.id,
        kind: 'requirement-rule',
        confidence: reasons.some((r) => /Explicit|Structured/.test(r)) ? 'medium' : 'low',
        reasons,
      });
    }
  }

  for (const test of snapshot.tests) {
    if (requirement.testIds.includes(test.id) || test.requirementIds.includes(requirement.id)) {
      suggestions.push({
        targetId: test.id,
        kind: 'requirement-test',
        confidence: 'medium',
        reasons: ['Existing test↔requirement id link (discovered-only; not verification).'],
      });
    }
  }

  return suggestions.sort(
    (a, b) =>
      confidenceRank(b.confidence) - confidenceRank(a.confidence) || a.targetId.localeCompare(b.targetId),
  );
}

/** Attach suggestions as proposed associations — never accepted/approved. */
export function applySuggestionsAsProposed(
  store: RequirementStore,
  requirementId: string,
  snapshot: DocumentationSnapshot,
): RequirementStore {
  const req = store.requirements.find((r) => r.id === requirementId);
  if (!req) return store;
  let next = store;
  for (const suggestion of suggestRequirementAssociations(req, snapshot)) {
    next = addRequirementAssociation(next, {
      kind: suggestion.kind,
      requirementId,
      targetId: suggestion.targetId,
      origin: 'suggested',
      reviewStatus: 'proposed',
      confidence: suggestion.confidence,
      suggestionReasons: suggestion.reasons,
      note: 'Deterministic suggestion only; not approved; not a satisfaction claim.',
    });
  }
  return next;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function tokenize(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .split(/[^a-z0-9_/-]+/)
      .filter((t) => t.length > 2),
  );
}

function confidenceRank(value: RequirementAssociationRecord['confidence']): number {
  return value === 'high' ? 3 : value === 'medium' ? 2 : value === 'low' ? 1 : 0;
}
