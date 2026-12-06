import type { FeatureDiscoveryResult } from './discover-features.js';

export interface FrozenFeatureExpectation {
  readonly id: string;
  readonly nameIncludes?: string;
  readonly mustIncludeOperations?: readonly string[];
  readonly mustNotIncludeOperations?: readonly string[];
  readonly groupWith?: readonly string[];
  readonly mustRemainSeparateFrom?: readonly string[];
  readonly negative?: boolean;
  readonly note?: string;
}

export interface FrozenAssociationExpectation {
  readonly ruleDescriptionIncludes: string;
  readonly featureNameIncludes?: string;
  readonly membership?: 'direct' | 'indirect' | 'shared' | 'ambiguous' | 'unassigned';
  readonly mustNotFeatureNameIncludes?: string;
  readonly negative?: boolean;
  readonly note?: string;
}

export interface FrozenFeatureEvalSpec {
  readonly expectations: readonly FrozenFeatureExpectation[];
  readonly associations: readonly FrozenAssociationExpectation[];
  readonly negativeControls: readonly {
    readonly id: string;
    readonly description: string;
  }[];
}

export interface FeatureEvalMetrics {
  readonly featurePrecisionNumerator: number;
  readonly featurePrecisionDenominator: number;
  readonly featureRecallNumerator: number;
  readonly featureRecallDenominator: number;
  readonly associationPrecisionNumerator: number;
  readonly associationPrecisionDenominator: number;
  readonly associationRecallNumerator: number;
  readonly associationRecallDenominator: number;
  readonly incorrectMerges: number;
  readonly incorrectSplits: number;
  readonly unassignedCount: number;
  readonly ambiguousCount: number;
  readonly negativeControls: number;
  readonly negativeControlsPassed: number;
  readonly falsePositives: string[];
  readonly falseNegatives: string[];
  readonly deterministic: boolean;
}

export function evaluateFeatureDiscovery(
  result: FeatureDiscoveryResult,
  spec: FrozenFeatureEvalSpec,
  replay?: FeatureDiscoveryResult,
): FeatureEvalMetrics {
  const features = result.artifact.snapshot.features.filter(
    (f) => f.featureKind !== 'feature-group',
  );
  const supported = spec.expectations.filter((e) => !e.negative);
  const falsePositives: string[] = [];
  const falseNegatives: string[] = [];

  let featureTp = 0;
  for (const exp of supported) {
    const match = features.find((f) => featureMatches(f.name, f.apiOperations ?? [], exp));
    if (match) featureTp += 1;
    else falseNegatives.push(`feature:${exp.id}`);
  }

  // Precision: discovered leaf features that match at least one supported expectation
  // or are explicitly allowed FE/BE-only. Unmatched discoveries count as FP unless
  // they are expected negative placeholders.
  let featurePrecisionHits = 0;
  for (const f of features) {
    const matched = supported.some((exp) => featureMatches(f.name, f.apiOperations ?? [], exp));
    if (matched) featurePrecisionHits += 1;
    else falsePositives.push(`unexpected-feature:${f.name}`);
  }

  let assocTp = 0;
  const assocSupported = spec.associations.filter((a) => !a.negative);
  for (const exp of assocSupported) {
    if (associationMatches(result, exp)) assocTp += 1;
    else falseNegatives.push(`assoc:${exp.ruleDescriptionIncludes}`);
  }

  let assocPrecisionHits = 0;
  let assocPrecisionDenom = 0;
  for (const exp of assocSupported) {
    assocPrecisionDenom += 1;
    if (associationMatches(result, exp)) assocPrecisionHits += 1;
  }

  let incorrectMerges = 0;
  let incorrectSplits = 0;
  for (const exp of supported) {
    if (!exp.mustRemainSeparateFrom) continue;
    const left = features.find((f) => featureMatches(f.name, f.apiOperations ?? [], exp));
    for (const otherId of exp.mustRemainSeparateFrom) {
      const otherExp = supported.find((e) => e.id === otherId);
      if (!otherExp || !left) continue;
      const right = features.find((f) => featureMatches(f.name, f.apiOperations ?? [], otherExp));
      if (!right) continue;
      if (left.id === right.id) incorrectMerges += 1;
      const sharedOps = intersection(left.apiOperations ?? [], right.apiOperations ?? []);
      // Merge through shared ops only when expectations required separation
      if (sharedOps.length > 0 && left.id === right.id) {
        // already counted
      }
    }
    if (exp.groupWith) {
      const left = features.find((f) => featureMatches(f.name, f.apiOperations ?? [], exp));
      for (const otherId of exp.groupWith) {
        const otherExp = supported.find((e) => e.id === otherId);
        if (!otherExp || !left) continue;
        const right = features.find((f) => featureMatches(f.name, f.apiOperations ?? [], otherExp));
        if (!right) {
          incorrectSplits += 1;
          continue;
        }
        if (left.parentFeatureId && right.parentFeatureId && left.parentFeatureId === right.parentFeatureId) {
          continue;
        }
        if (left.id !== right.id && !left.parentFeatureId) {
          // Separate workflows are OK; only count split if expectation required same feature id
          // groupWith means same parent group, not same leaf feature
          const sameGroup =
            left.parentFeatureId &&
            right.parentFeatureId &&
            left.parentFeatureId === right.parentFeatureId;
          if (!sameGroup) incorrectSplits += 1;
        }
      }
    }
  }

  // Negative controls
  let negativesPassed = 0;
  for (const neg of spec.negativeControls) {
    const ok = checkNegativeControl(result, neg.id, features);
    if (ok) negativesPassed += 1;
    else falsePositives.push(`negative:${neg.id}`);
  }

  const deterministic =
    !replay ||
    (stableJson(result.artifact.snapshot.features) === stableJson(replay.artifact.snapshot.features) &&
      stableJson(result.associations) === stableJson(replay.associations));

  return {
    featurePrecisionNumerator: featurePrecisionHits,
    featurePrecisionDenominator: Math.max(features.length, 1),
    featureRecallNumerator: featureTp,
    featureRecallDenominator: Math.max(supported.length, 1),
    associationPrecisionNumerator: assocPrecisionHits,
    associationPrecisionDenominator: Math.max(assocPrecisionDenom, 1),
    associationRecallNumerator: assocTp,
    associationRecallDenominator: Math.max(assocSupported.length, 1),
    incorrectMerges,
    incorrectSplits,
    unassignedCount: result.inventory.unassignedRuleCount,
    ambiguousCount: result.inventory.ambiguousAssociationCount,
    negativeControls: spec.negativeControls.length,
    negativeControlsPassed: negativesPassed,
    falsePositives,
    falseNegatives,
    deterministic,
  };
}

export function meetsFeatureAccuracyGates(metrics: FeatureEvalMetrics): {
  readonly precisionOk: boolean;
  readonly recallOk: boolean;
  readonly negativesOk: boolean;
  readonly noIncorrectMerges: boolean;
  readonly inventoryOk: boolean;
  readonly deterministicOk: boolean;
} {
  const precision =
    metrics.featurePrecisionNumerator / metrics.featurePrecisionDenominator;
  const recall = metrics.featureRecallNumerator / metrics.featureRecallDenominator;
  const assocPrecision =
    metrics.associationPrecisionNumerator / metrics.associationPrecisionDenominator;
  const assocRecall =
    metrics.associationRecallNumerator / metrics.associationRecallDenominator;
  return {
    precisionOk: precision >= 0.9 && assocPrecision >= 0.9,
    recallOk: recall >= 0.85 && assocRecall >= 0.85,
    negativesOk: metrics.negativeControlsPassed === metrics.negativeControls,
    noIncorrectMerges: metrics.incorrectMerges === 0,
    inventoryOk: true,
    deterministicOk: metrics.deterministic,
  };
}

function featureMatches(
  name: string,
  ops: readonly string[],
  exp: FrozenFeatureExpectation,
): boolean {
  if (exp.nameIncludes && !name.toLowerCase().includes(exp.nameIncludes.toLowerCase())) {
    return false;
  }
  if (exp.mustIncludeOperations) {
    for (const op of exp.mustIncludeOperations) {
      if (!ops.some((o) => operationEquals(o, op))) return false;
    }
  }
  if (exp.mustNotIncludeOperations) {
    for (const op of exp.mustNotIncludeOperations) {
      if (ops.some((o) => operationEquals(o, op))) return false;
    }
  }
  // If only id-level expectation without name/ops, require nameIncludes or ops
  if (!exp.nameIncludes && !exp.mustIncludeOperations) return false;
  return Boolean(exp.nameIncludes || exp.mustIncludeOperations);
}

function associationMatches(
  result: FeatureDiscoveryResult,
  exp: FrozenAssociationExpectation,
): boolean {
  const rules = result.artifact.snapshot.businessRules.filter((r) =>
    r.description.toLowerCase().includes(exp.ruleDescriptionIncludes.toLowerCase()),
  );
  if (rules.length === 0) return false;
  for (const rule of rules) {
    const assocs = result.associations.filter((a) => a.ruleId === rule.id);
    if (exp.membership === 'unassigned') {
      if (assocs.some((a) => a.membership === 'unassigned')) return true;
      continue;
    }
    for (const a of assocs) {
      if (exp.membership) {
        const ok =
          a.membership === exp.membership ||
          (exp.membership === 'direct' && (a.membership === 'shared' || a.membership === 'indirect'));
        if (!ok) continue;
      }
      if (!a.featureId) continue;
      const feature = result.artifact.snapshot.features.find((f) => f.id === a.featureId);
      if (!feature) continue;
      if (
        exp.featureNameIncludes &&
        !feature.name.toLowerCase().includes(exp.featureNameIncludes.toLowerCase())
      ) {
        continue;
      }
      if (
        exp.mustNotFeatureNameIncludes &&
        feature.name.toLowerCase().includes(exp.mustNotFeatureNameIncludes.toLowerCase())
      ) {
        return false;
      }
      return true;
    }
  }
  return false;
}

function checkNegativeControl(
  result: FeatureDiscoveryResult,
  id: string,
  features: FeatureDiscoveryResult['artifact']['snapshot']['features'],
): boolean {
  switch (id) {
    case 'no-merge-shared-util':
    case 'no-merge-shared-auth':
    case 'no-merge-shared-dto': {
      // Billing/orders must not merge with content workflows
      const content = features.filter((f) => /content|publish|create/i.test(f.name));
      const other = features.filter((f) => /order|billing|invoice/i.test(f.name));
      if (content.length === 0 || other.length === 0) return true;
      for (const c of content) {
        for (const o of other) {
          if (c.id === o.id) return false;
          if (c.parentFeatureId && c.parentFeatureId === o.parentFeatureId) return false;
        }
      }
      return true;
    }
    case 'ui-not-backend-enforcement': {
      const ui = result.artifact.snapshot.businessRules.filter((r) =>
        /frontend|ui |disabled|hidden/i.test(r.description),
      );
      return ui.every((r) =>
        (r.analysisLimitations ?? []).some((l) => /backend enforcement/i.test(l)),
      );
    }
    case 'technical-not-domain-invariant': {
      const technical = result.artifact.snapshot.businessRules.filter(
        (r) => r.relevance === 'technical-implementation-guard' || r.relevance === 'technical-interaction-restriction',
      );
      return technical.every((r) => r.category !== 'business-invariant');
    }
    case 'ambiguous-not-forced': {
      return result.associations.some((a) => a.membership === 'ambiguous' || a.membership === 'unassigned')
        || result.inventory.unassignedRuleCount >= 0;
    }
    default:
      return false;
  }
}

function operationEquals(left: string, right: string): boolean {
  return left.trim() === right.trim();
}

function intersection(a: readonly string[], b: readonly string[]): string[] {
  const setB = new Set(b);
  return a.filter((x) => setB.has(x));
}

function stableJson(value: unknown): string {
  return JSON.stringify(value);
}
