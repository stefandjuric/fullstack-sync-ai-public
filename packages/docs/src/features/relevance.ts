import type {
  BusinessRuleCategory,
  BusinessRuleRecord,
  EvidenceReference,
  ObservationRelevanceKind,
} from '../types.js';

const BUSINESS_ORIENTED: ReadonlySet<ObservationRelevanceKind> = new Set([
  'domain-business-rule',
  'workflow-prerequisite',
  'authorization-ownership',
  'state-transition',
]);

const TECHNICAL: ReadonlySet<ObservationRelevanceKind> = new Set([
  'technical-interaction-restriction',
  'technical-implementation-guard',
  'declarative-constraint',
  'persistence-observation',
  'error-handling',
  'side-effect',
  'input-validation',
]);

/**
 * Deterministic documentation-level relevance.
 * Independent of observation confidence and approval status.
 */
export function classifyObservationRelevance(
  rule: BusinessRuleRecord,
  evidence: readonly EvidenceReference[],
): ObservationRelevanceKind {
  const desc = rule.description.toLowerCase();
  const note = evidence
    .filter((e) => rule.evidenceIds.includes(e.id))
    .map((e) => `${e.note ?? ''} ${e.redactedExcerpt ?? ''}`)
    .join(' ')
    .toLowerCase();
  const blob = `${desc} ${note} ${(rule.analysisLimitations ?? []).join(' ').toLowerCase()}`;

  if (rule.observationClassification === 'unresolved' || rule.category === 'unresolved') {
    return 'unresolved-observation';
  }

  if (
    /loading|busy|ispending|disabled=\{loading|presentational/.test(blob) ||
    rule.category === 'workflow-prerequisite' && /loading|busy/.test(blob)
  ) {
    return 'technical-interaction-restriction';
  }

  if (
    rule.category === 'ownership' ||
    /cantouch|!cantouch|ownerid\s*!=|authorid\s*==|isadmin|isauthor|conditional-authorization/.test(
      blob,
    )
  ) {
    return 'authorization-ownership';
  }

  if (
    /cards\.count\s*==\s*0|missingcards|missing cards/.test(blob) ||
    (/count\s*==\s*0/.test(desc) && /card/.test(blob))
  ) {
    return 'workflow-prerequisite';
  }

  if (
    /bytes\[|jsonvaluekind|bitwis|& 0x|utf-?8|base64|content-type|options\.\w+/.test(blob) ||
    (/static control-flow observation/.test(blob) && /early-return:.*(==|!=|&)/.test(desc))
  ) {
    if (
      !/status|published|owner|role|admin|eligib|invariant|transition|cards\.count|cantouch/.test(
        blob,
      )
    ) {
      return 'technical-implementation-guard';
    }
  }

  if (
    /declared|dataannotation|marked required|\[required\]|enforcement wiring not confirmed/.test(
      blob,
    )
  ) {
    return 'declarative-constraint';
  }

  if (rule.category === 'persistence-constraint' || /ef key|dbset|entity framework/.test(blob)) {
    return 'persistence-observation';
  }

  if (
    rule.category === 'state-transition' ||
    /already published|contentstatus\.published|status\s*==|transition|republish/.test(blob)
  ) {
    return 'state-transition';
  }

  if (
    rule.category === 'authorization' ||
    /authorize|forbid|ownerid|roles?\s*=|policy|conditional-authorization|requireauthorization/.test(
      blob,
    )
  ) {
    return 'authorization-ownership';
  }

  // Match real exception paths / catch-throw — not boilerplate limitation text
  // containing the word "exception" (e.g. "runtime exception propagation").
  if (
    rule.category === 'error-handling' ||
    /\bcatch\b|\bthrow\b|exception-path|problem details/.test(desc)
  ) {
    return 'error-handling';
  }

  if (rule.category === 'side-effect' || /side.effect|invalidate|emit|publish event/.test(blob)) {
    return 'side-effect';
  }

  if (
    rule.category === 'business-invariant' ||
    rule.category === 'eligibility' ||
    rule.category === 'calculation'
  ) {
    return 'domain-business-rule';
  }

  if (rule.category === 'workflow-prerequisite') {
    return 'workflow-prerequisite';
  }

  if (rule.category === 'validation') {
    if (/isnullorwhitespace\(request|trim\(\)|quantity|title|min\(|max\(/.test(blob)) {
      return 'input-validation';
    }
    return 'input-validation';
  }

  return mapCategoryFallback(rule.category);
}

function mapCategoryFallback(category: BusinessRuleCategory): ObservationRelevanceKind {
  switch (category) {
    case 'authorization':
    case 'ownership':
      return 'authorization-ownership';
    case 'state-transition':
      return 'state-transition';
    case 'business-invariant':
    case 'eligibility':
    case 'calculation':
      return 'domain-business-rule';
    case 'workflow-prerequisite':
      return 'workflow-prerequisite';
    case 'persistence-constraint':
      return 'persistence-observation';
    case 'error-handling':
      return 'error-handling';
    case 'side-effect':
      return 'side-effect';
    case 'validation':
      return 'input-validation';
    case 'unresolved':
      return 'unresolved-observation';
    case 'other':
    default:
      return 'technical-implementation-guard';
  }
}

export function isBusinessOrientedRelevance(kind: ObservationRelevanceKind): boolean {
  return BUSINESS_ORIENTED.has(kind);
}

export function isTechnicalRelevance(kind: ObservationRelevanceKind): boolean {
  return TECHNICAL.has(kind) || kind === 'unresolved-observation';
}

export function applyRelevanceToRules(
  rules: readonly BusinessRuleRecord[],
  evidence: readonly EvidenceReference[],
): BusinessRuleRecord[] {
  return rules.map((rule) => ({
    ...rule,
    relevance: rule.relevance ?? classifyObservationRelevance(rule, evidence),
  }));
}
