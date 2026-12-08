import type { DocumentationArtifact } from '../types.js';

export interface FrozenExpectation {
  readonly id: string;
  readonly layer: 'frontend' | 'backend';
  readonly category: string;
  /** Substring that must appear in rule description or condition raw text. */
  readonly match: string;
  readonly classification?: 'observed' | 'inferred' | 'unresolved';
  /** When true, matching an observation is a false positive (negative control). */
  readonly negativeControl?: boolean;
  readonly negativeKind?:
    | 'loading-guard-as-invariant'
    | 'comment-as-observed'
    | 'policy-fully-resolved'
    | 'other';
}

export interface ExtractionEvalMetrics {
  readonly supportedExpected: number;
  readonly supportedMatched: number;
  readonly supportedPrecisionNumerator: number;
  readonly supportedPrecisionDenominator: number;
  readonly supportedRecallNumerator: number;
  readonly supportedRecallDenominator: number;
  readonly negativeControls: number;
  readonly negativeControlsPassed: number;
  readonly falsePositives: string[];
  readonly falseNegatives: string[];
  readonly categoryAccuracyNumerator: number;
  readonly categoryAccuracyDenominator: number;
  readonly frontendMatched: number;
  readonly frontendExpected: number;
  readonly backendMatched: number;
  readonly backendExpected: number;
}

function ruleHaystack(artifact: DocumentationArtifact): {
  id: string;
  text: string;
  category: string;
  classification: string;
  limitations: string;
}[] {
  return artifact.snapshot.businessRules.map((r) => {
    const cond =
      r.condition && 'raw' in r.condition
        ? String(r.condition.raw ?? '')
        : r.condition && 'subject' in r.condition
          ? `${r.condition.subject ?? ''} ${r.condition.value ?? ''}`
          : '';
    return {
      id: r.id,
      text: `${r.description} ${cond} ${(r.analysisLimitations ?? []).join(' ')}`.toLowerCase(),
      category: r.category,
      classification: r.observationClassification,
      limitations: (r.analysisLimitations ?? []).join(' ').toLowerCase(),
    };
  });
}

/**
 * Evaluate extraction against frozen expectations.
 * Supported-pattern recall excludes negative controls from the denominator.
 */
export function evaluateExtractionAgainstFrozen(
  artifact: DocumentationArtifact,
  expectations: readonly FrozenExpectation[],
): ExtractionEvalMetrics {
  const rules = ruleHaystack(artifact);
  const supported = expectations.filter((e) => !e.negativeControl);
  const negatives = expectations.filter((e) => e.negativeControl);

  const matchedIds = new Set<string>();
  const falseNegatives: string[] = [];
  let categoryHits = 0;
  let categoryTotal = 0;
  let feMatched = 0;
  let beMatched = 0;
  const feExpected = supported.filter((e) => e.layer === 'frontend').length;
  const beExpected = supported.filter((e) => e.layer === 'backend').length;

  for (const exp of supported) {
    const hit = rules.find((r) => r.text.includes(exp.match.toLowerCase()));
    if (!hit) {
      falseNegatives.push(exp.id);
      continue;
    }
    matchedIds.add(hit.id);
    if (exp.layer === 'frontend') feMatched += 1;
    else beMatched += 1;
    if (exp.category) {
      categoryTotal += 1;
      if (hit.category === exp.category) categoryHits += 1;
    }
    if (exp.classification && hit.classification !== exp.classification) {
      // count as category-style miss for classification accuracy via falseNegatives note
      falseNegatives.push(`${exp.id}:classification`);
    }
  }

  const falsePositives: string[] = [];
  let negativesPassed = 0;
  for (const neg of negatives) {
    if (neg.negativeKind === 'loading-guard-as-invariant') {
      const overclaim = rules.find(
        (r) =>
          r.text.includes(neg.match.toLowerCase()) &&
          r.category === 'business-invariant',
      );
      if (overclaim) falsePositives.push(neg.id);
      else negativesPassed += 1;
    } else if (neg.negativeKind === 'comment-as-observed') {
      const overclaim = rules.find(
        (r) =>
          r.text.includes(neg.match.toLowerCase()) &&
          r.classification === 'observed',
      );
      if (overclaim) falsePositives.push(neg.id);
      else negativesPassed += 1;
    } else if (neg.negativeKind === 'policy-fully-resolved') {
      // Pass if matching policy rules retain definition/static limitations (no full-resolution claim)
      const policyRules = rules.filter((r) => r.text.includes(neg.match.toLowerCase()));
      const overclaim = policyRules.some(
        (r) =>
          !r.limitations.includes('policy') &&
          !r.limitations.includes('definition') &&
          !r.limitations.includes('static'),
      );
      if (overclaim) falsePositives.push(neg.id);
      else negativesPassed += 1;
    } else {
      const overclaim = rules.find((r) => r.text.includes(neg.match.toLowerCase()));
      if (overclaim) falsePositives.push(neg.id);
      else negativesPassed += 1;
    }
  }

  // recount matched without classification-only misses
  const hardMisses = falseNegatives.filter((x) => !x.includes(':'));
  const supportedMatchedHard = supported.length - hardMisses.length;

  return {
    supportedExpected: supported.length,
    supportedMatched: supportedMatchedHard,
    supportedPrecisionNumerator: supportedMatchedHard,
    supportedPrecisionDenominator: Math.max(supportedMatchedHard + falsePositives.length, 1),
    supportedRecallNumerator: supportedMatchedHard,
    supportedRecallDenominator: Math.max(supported.length, 1),
    negativeControls: negatives.length,
    negativeControlsPassed: negativesPassed,
    falsePositives,
    falseNegatives,
    categoryAccuracyNumerator: categoryHits,
    categoryAccuracyDenominator: Math.max(categoryTotal, 1),
    frontendMatched: feMatched,
    frontendExpected: feExpected,
    backendMatched: beMatched,
    backendExpected: beExpected,
  };
}

export function meetsAccuracyGates(metrics: ExtractionEvalMetrics): {
  readonly precisionOk: boolean;
  readonly recallOk: boolean;
  readonly negativesOk: boolean;
} {
  const precision =
    metrics.supportedPrecisionNumerator / metrics.supportedPrecisionDenominator;
  const recall = metrics.supportedRecallNumerator / metrics.supportedRecallDenominator;
  return {
    precisionOk: precision >= 0.9,
    recallOk: recall >= 0.85,
    negativesOk: metrics.negativeControlsPassed === metrics.negativeControls,
  };
}
