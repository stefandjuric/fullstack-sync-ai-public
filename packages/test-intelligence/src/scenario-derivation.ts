import type { ApprovedRequirement, BusinessRuleRecord, StructuredCondition } from '@fssync/docs';
import { createHash } from 'node:crypto';
import type {
  DerivedGapScenario,
  GapDerivationMethod,
  GapLayerKind,
  GapScenarioAuthority,
  GapScenarioOrigin,
  ScenarioDerivationDiagnostic,
  TestGapOptions,
  TestGapScope,
} from './gap-types.js';
import type { TestScenarioRecord } from './types.js';

interface DerivationResult {
  readonly scenarios: readonly DerivedGapScenario[];
  readonly diagnostics: readonly ScenarioDerivationDiagnostic[];
  readonly omittedScenarioCount: number;
  readonly truncatedDerivation: boolean;
  readonly unsupportedCombinationCount: number;
}

/**
 * Bounded scenario derivation from approved requirements, observed rules,
 * API contracts, explicit conditions, and human-authored scenarios.
 * Does not invent complementary domain values or promote derived scenarios.
 */
export function deriveGapScenarios(input: {
  readonly projectId: string;
  readonly businessRules: readonly BusinessRuleRecord[];
  readonly requirements: readonly ApprovedRequirement[];
  readonly existingScenarios: readonly TestScenarioRecord[];
  readonly scope?: TestGapScope;
  readonly options?: TestGapOptions;
  readonly includeApiContractScenarios?: boolean;
}): DerivationResult {
  const maxPerSource = input.options?.maxScenariosPerSource ?? 12;
  const maxCompound = input.options?.maxCompoundCombinations ?? 4;
  const diagnostics: ScenarioDerivationDiagnostic[] = [];
  const scenarios: DerivedGapScenario[] = [];
  let omitted = 0;
  let truncated = false;
  let unsupportedCombos = 0;

  const scopedReqs = filterRequirements(input.requirements, input.scope);
  // Requirement-only scopes analyze requirement scenarios without expanding the full rule inventory.
  const scopedRules = filterRules(input.businessRules, input.scope);

  for (const rule of scopedRules) {
    const derived = deriveFromBusinessRule(rule, maxPerSource, maxCompound);
    scenarios.push(...derived.scenarios);
    omitted += derived.omitted;
    truncated = truncated || derived.truncated;
    unsupportedCombos += derived.unsupportedCombos;
    diagnostics.push(...derived.diagnostics);
  }

  for (const req of scopedReqs) {
    const derived = deriveFromRequirement(req, maxPerSource);
    scenarios.push(...derived.scenarios);
    omitted += derived.omitted;
    truncated = truncated || derived.truncated;
    diagnostics.push(...derived.diagnostics);
  }

  if (input.options?.includeHumanAuthoredScenarios !== false) {
    for (const scenario of input.existingScenarios) {
      if (
        input.scope?.scenarioIds &&
        input.scope.scenarioIds.length > 0 &&
        !input.scope.scenarioIds.includes(scenario.id)
      ) {
        continue;
      }
      scenarios.push(fromHumanAuthoredScenario(scenario));
    }
  }

  const deduped = deduplicateScenarios(scenarios);
  if (deduped.length < scenarios.length) {
    diagnostics.push({
      code: 'SCENARIO_DEDUPED',
      severity: 'info',
      message: `Deduplicated ${scenarios.length - deduped.length} equivalent derived scenarios.`,
    });
  }

  return {
    scenarios: sortScenarios(deduped),
    diagnostics,
    omittedScenarioCount: omitted,
    truncatedDerivation: truncated,
    unsupportedCombinationCount: unsupportedCombos,
  };
}

function filterRules(
  rules: readonly BusinessRuleRecord[],
  scope?: TestGapScope,
): BusinessRuleRecord[] {
  if (!scope) return [...rules];
  const hasRuleScope = Boolean(scope.businessRuleIds?.length);
  const hasFeatureScope = Boolean(scope.featureIds?.length);
  const hasReqScope = Boolean(scope.requirementKeys?.length);
  // Requirement-only scopes analyze requirements alone (no silent full-rule expansion).
  if (hasReqScope && !hasRuleScope && !hasFeatureScope) return [];
  return rules.filter((r) => {
    if (hasRuleScope && !scope.businessRuleIds!.includes(r.id)) return false;
    if (hasFeatureScope) {
      if (r.featureIds.length === 0) return true;
      if (!r.featureIds.some((f) => scope.featureIds!.includes(f))) return false;
    }
    return true;
  });
}

function filterRequirements(
  requirements: readonly ApprovedRequirement[],
  scope?: TestGapScope,
): ApprovedRequirement[] {
  if (!scope) return requirements.filter((r) => r.status === 'approved');
  const hasReqScope = Boolean(scope.requirementKeys?.length);
  const hasRuleScope = Boolean(scope.businessRuleIds?.length);
  const hasFeatureScope = Boolean(scope.featureIds?.length);
  // Rule-only or feature-only scopes do not silently expand into requirements.
  if ((hasRuleScope || hasFeatureScope) && !hasReqScope) return [];
  return requirements.filter((r) => {
    if (r.status !== 'approved') return false;
    if (hasReqScope) {
      const key = `${r.id}@${r.revision}`;
      if (
        !scope.requirementKeys!.includes(key) &&
        !scope.requirementKeys!.includes(r.id)
      ) {
        return false;
      }
    }
    return true;
  });
}

function deriveFromBusinessRule(
  rule: BusinessRuleRecord,
  maxPerSource: number,
  maxCompound: number,
): {
  scenarios: DerivedGapScenario[];
  omitted: number;
  truncated: boolean;
  unsupportedCombos: number;
  diagnostics: ScenarioDerivationDiagnostic[];
} {
  const diagnostics: ScenarioDerivationDiagnostic[] = [];
  const out: DerivedGapScenario[] = [];
  let omitted = 0;
  let truncated = false;
  let unsupportedCombos = 0;
  const layer = inferLayer(rule);

  // Technical guards create high NO_MATCHING noise without actionable scenario semantics.
  // Keep an explicit unsupported scenario rather than expanding into gap spam.
  if (
    rule.relevance === 'technical-implementation-guard' ||
    rule.relevance === 'technical-interaction-restriction'
  ) {
    out.push(
      baseScenario({
        origin: 'observed-business-rule',
        authority: 'observed-implementation',
        derivationMethod: 'unsupported-semantics',
        title: `${rule.id}: technical guard (not expanded)`,
        rule,
        layer,
        derivationConfidence: 'unresolved',
        limitations: [
          `Rule relevance is ${rule.relevance} — not expanded into candidate gap scenarios`,
          'Absence of matching tests for technical guards is not reported as a potential product gap',
        ],
      }),
    );
    diagnostics.push({
      code: 'TECHNICAL_RULE_NOT_EXPANDED',
      severity: 'info',
      message: `Skipped scenario expansion for technical-relevance rule ${rule.id}.`,
      relatedIds: [rule.id],
    });
    return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
  }

  const condition = rule.condition;
  if (!condition) {
    out.push(
      baseScenario({
        origin: 'observed-business-rule',
        authority: 'observed-implementation',
        derivationMethod: 'unsupported-semantics',
        title: `${rule.id}: unstructured observed rule`,
        rule,
        layer,
        derivationConfidence: 'unresolved',
        limitations: ['No structured condition — unresolved scenario derivation'],
      }),
    );
    return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
  }

  if (condition.kind === 'opaque') {
    out.push(
      baseScenario({
        origin: 'observed-business-rule',
        authority: 'observed-implementation',
        derivationMethod: 'unsupported-semantics',
        title: `${rule.id}: opaque condition`,
        rule,
        layer,
        derivationConfidence: 'unresolved',
        limitations: ['Opaque condition is not machine-derived into scenarios'],
        evidenceIds: condition.evidenceIds,
      }),
    );
    return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
  }

  const structured = condition as StructuredCondition;

  if (structured.kind === 'custom' && structured.raw) {
    const bound = parseNumericBound(structured.raw);
    if (bound) {
      const boundaryScenarios = deriveNumericBoundaries(rule, bound, layer);
      for (const s of boundaryScenarios) {
        if (out.length >= maxPerSource) {
          omitted += 1;
          truncated = true;
          continue;
        }
        out.push(s);
      }
      return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
    }

    const membership = parseMembership(structured.raw);
    if (membership) {
      for (const value of membership.values.slice(0, maxPerSource)) {
        out.push(
          baseScenario({
            origin: 'observed-business-rule',
            authority: 'observed-implementation',
            derivationMethod: 'enum-or-literal-state',
            title: `${rule.id}: ${membership.subject} in {${value}}`,
            rule,
            layer,
            input: `${membership.subject}=${value}`,
            conditionSubject: membership.subject,
            conditionKind: 'membership',
            conditionValue: value,
            conditionRaw: structured.raw,
            boundaryKind: 'enum-member',
            expectedOrObservedOutcome: rule.observedOutcome,
            rejectedOutcome: rule.rejectionOutcome,
            derivationConfidence: 'high',
          }),
        );
      }
      if (membership.values.length > maxPerSource) {
        omitted += membership.values.length - maxPerSource;
        truncated = true;
      }
      return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
    }

    const combo = parseBooleanCombo(structured.raw);
    if (combo) {
      // Preserve original compound; derive only the whole conjunction/disjunction — no Cartesian product.
      out.push(
        baseScenario({
          origin: 'observed-business-rule',
          authority: 'observed-implementation',
          derivationMethod: 'compound-bounded',
          title: `${rule.id}: compound ${combo.op.toUpperCase()} condition`,
          rule,
          layer,
          input: structured.raw,
          conditionRaw: structured.raw,
          conditionKind: combo.op,
          expectedOrObservedOutcome: rule.observedOutcome,
          rejectedOutcome: rule.rejectionOutcome,
          derivationConfidence: 'medium',
          limitations: [
            'Compound condition preserved without exhaustive truth-table expansion',
            `Bounded combination limit=${maxCompound}; Cartesian products are not generated`,
          ],
        }),
      );
      if (combo.parts.length > maxCompound) {
        unsupportedCombos += 1;
        omitted += 1;
        truncated = true;
        diagnostics.push({
          code: 'COMPOUND_TRUNCATED',
          severity: 'warning',
          message: `Compound condition on ${rule.id} exceeds bounded combination limit; exhaustive coverage not claimed.`,
          relatedIds: [rule.id],
        });
      }
      return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
    }

    // Decimal / unsupported custom
    if (looksLikeDecimalBound(structured.raw)) {
      out.push(
        baseScenario({
          origin: 'observed-business-rule',
          authority: 'observed-implementation',
          derivationMethod: 'unresolved-boundary',
          title: `${rule.id}: unresolved decimal boundary`,
          rule,
          layer,
          conditionRaw: structured.raw,
          boundaryKind: 'unresolved',
          derivationConfidence: 'unresolved',
          limitations: [
            'Decimal boundary semantics unresolved — floating-point epsilon not invented',
          ],
        }),
      );
      return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
    }
  }

  // Required / empty checks
  if (isRequiredField(structured)) {
    out.push(
      baseScenario({
        origin: 'observed-business-rule',
        authority: 'observed-implementation',
        derivationMethod: 'required-field',
        title: `${rule.id}: required ${structured.subject ?? 'field'} present`,
        rule,
        layer,
        input: `${structured.subject}=non-empty`,
        conditionSubject: structured.subject,
        conditionKind: structured.kind,
        conditionValue: 'non-empty',
        boundaryKind: 'empty-vs-non-empty',
        expectedOrObservedOutcome: rule.observedOutcome ?? 'accepted',
        derivationConfidence: 'high',
      }),
    );
    out.push(
      baseScenario({
        origin: 'observed-business-rule',
        authority: 'observed-implementation',
        derivationMethod: 'required-field',
        title: `${rule.id}: required ${structured.subject ?? 'field'} missing/empty`,
        rule,
        layer,
        input: `${structured.subject}=empty`,
        conditionSubject: structured.subject,
        conditionKind: structured.kind,
        conditionValue: 'empty',
        boundaryKind: 'empty-vs-non-empty',
        expectedOrObservedOutcome: rule.rejectionOutcome ?? 'rejected',
        rejectedOutcome: rule.rejectionOutcome,
        derivationConfidence: 'high',
        limitations: [
          'Empty-string rejection does not imply whitespace rejection unless source supports it',
        ],
      }),
    );
    return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
  }

  // Literal equality / state
  if (structured.kind === 'equals' || structured.kind === 'not-equals') {
    out.push(
      baseScenario({
        origin: 'observed-business-rule',
        authority: 'observed-implementation',
        derivationMethod: 'enum-or-literal-state',
        title: `${rule.id}: ${structured.subject}=${structured.value} (${structured.kind})`,
        rule,
        layer,
        input: `${structured.subject}=${structured.value}`,
        conditionSubject: structured.subject,
        conditionKind: structured.kind,
        conditionValue: structured.value,
        boundaryKind: 'exact',
        expectedOrObservedOutcome:
          structured.kind === 'equals'
            ? rule.observedOutcome
            : rule.rejectionOutcome ?? rule.observedOutcome,
        rejectedOutcome: rule.rejectionOutcome,
        derivationConfidence: 'high',
        limitations: [
          'Guard on one literal does not establish complementary allowed states',
        ],
      }),
    );
    // Do NOT invent complementary allowed states from a single rejected guard.
    return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
  }

  if (structured.kind === 'truthy' || structured.kind === 'falsy') {
    out.push(
      baseScenario({
        origin: 'observed-business-rule',
        authority: 'observed-implementation',
        derivationMethod: 'boolean-guard',
        title: `${rule.id}: ${structured.subject} is ${structured.kind}`,
        rule,
        layer,
        input: `${structured.subject}=${structured.kind}`,
        conditionSubject: structured.subject,
        conditionKind: structured.kind,
        conditionValue: structured.kind === 'truthy' ? 'true' : 'false',
        expectedOrObservedOutcome: rule.observedOutcome,
        rejectedOutcome: rule.rejectionOutcome,
        derivationConfidence: 'high',
      }),
    );
    return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
  }

  out.push(
    baseScenario({
      origin: 'observed-business-rule',
      authority: 'observed-implementation',
      derivationMethod: 'business-rule-condition',
      title: `${rule.id}: observed condition`,
      rule,
      layer,
      conditionSubject: structured.subject,
      conditionKind: structured.kind,
      conditionValue: structured.value,
      conditionRaw: structured.raw,
      expectedOrObservedOutcome: rule.observedOutcome,
      rejectedOutcome: rule.rejectionOutcome,
      derivationConfidence: 'medium',
    }),
  );
  return { scenarios: out, omitted, truncated, unsupportedCombos, diagnostics };
}

function deriveFromRequirement(
  req: ApprovedRequirement,
  maxPerSource: number,
): {
  scenarios: DerivedGapScenario[];
  omitted: number;
  truncated: boolean;
  diagnostics: ScenarioDerivationDiagnostic[];
} {
  const diagnostics: ScenarioDerivationDiagnostic[] = [];
  const out: DerivedGapScenario[] = [];
  let omitted = 0;
  let truncated = false;

  const structured = req.structuredAcceptance ?? [];
  const nonMachine = new Set(req.nonMachineComparableCriteriaIndexes ?? []);

  if (structured.length === 0) {
    out.push(
      baseScenario({
        origin: 'approved-natural-language-requirement',
        authority: 'approved-expectation',
        derivationMethod: 'natural-language-requirement-unresolved',
        title: `${req.id}@${req.revision}: natural-language-only`,
        requirement: req,
        layer: 'unknown',
        derivationConfidence: 'unresolved',
        limitations: [
          'Natural-language-only requirement is not machine-comparable without structured evidence',
          'Lexical guessing into structured conditions is forbidden',
        ],
      }),
    );
    return { scenarios: out, omitted, truncated, diagnostics };
  }

  for (let i = 0; i < structured.length; i += 1) {
    if (out.length >= maxPerSource) {
      omitted += 1;
      truncated = true;
      continue;
    }
    const criterion = structured[i]!;
    if (nonMachine.has(i) || criterion.kind === 'custom' && !criterion.raw) {
      out.push(
        baseScenario({
          origin: 'approved-natural-language-requirement',
          authority: 'approved-expectation',
          derivationMethod: 'natural-language-requirement-unresolved',
          title: `${req.id}@${req.revision}: criterion[${i}] non-machine-comparable`,
          requirement: req,
          layer: 'unknown',
          derivationConfidence: 'unresolved',
          limitations: [`Acceptance criterion index ${i} marked non-machine-comparable`],
        }),
      );
      continue;
    }

    const criterionValue = criterion.value ?? '';
    const rejectionLike =
      Boolean(req.rejectedBehavior) &&
      criterionValue.length > 0 &&
      (norm(criterionValue) === norm(req.rejectedBehavior ?? '') ||
        /archiv|reject|forbid|deny|400|403/i.test(criterionValue) ||
        (req.rejectedBehavior !== undefined &&
          i > 0 &&
          Boolean(req.expectedBehavior)));
    out.push(
      baseScenario({
        origin: 'approved-structured-acceptance',
        authority: 'approved-expectation',
        derivationMethod: 'structured-acceptance-criterion',
        title: `${req.id}@${req.revision}: ${criterion.subject ?? 'criterion'}=${criterion.value ?? criterion.kind}`,
        requirement: req,
        layer: 'unknown',
        input: criterion.subject
          ? `${criterion.subject}=${criterion.value ?? criterion.kind}`
          : criterion.raw,
        conditionSubject: criterion.subject,
        conditionKind: criterion.kind,
        conditionValue: criterion.value,
        conditionRaw: criterion.raw,
        expectedOrObservedOutcome: rejectionLike
          ? req.rejectedBehavior ?? req.expectedBehavior
          : req.expectedBehavior,
        rejectedOutcome: req.rejectedBehavior,
        derivationConfidence: 'high',
        limitations: [
          'Matching a derived scenario does not claim full requirement satisfaction',
        ],
      }),
    );
  }

  // Natural-language criteria without structured counterparts
  for (let i = 0; i < req.acceptanceCriteria.length; i += 1) {
    if (structured[i]) continue;
    if (out.length >= maxPerSource) {
      omitted += 1;
      truncated = true;
      break;
    }
    out.push(
      baseScenario({
        origin: 'approved-natural-language-requirement',
        authority: 'approved-expectation',
        derivationMethod: 'natural-language-requirement-unresolved',
        title: `${req.id}@${req.revision}: NL criterion[${i}]`,
        requirement: req,
        layer: 'unknown',
        derivationConfidence: 'unresolved',
        limitations: [
          `Acceptance criterion text is not machine-structured: ${req.acceptanceCriteria[i]}`,
        ],
      }),
    );
  }

  return { scenarios: out, omitted, truncated, diagnostics };
}

function deriveNumericBoundaries(
  rule: BusinessRuleRecord,
  bound: { subject: string; op: string; value: number; integer: boolean },
  layer: GapLayerKind,
): DerivedGapScenario[] {
  if (!bound.integer) {
    return [
      baseScenario({
        origin: 'observed-business-rule',
        authority: 'observed-implementation',
        derivationMethod: 'unresolved-boundary',
        title: `${rule.id}: unresolved non-integer boundary ${bound.op} ${bound.value}`,
        rule,
        layer,
        conditionSubject: bound.subject,
        conditionRaw: `${bound.subject} ${bound.op} ${bound.value}`,
        boundaryKind: 'unresolved',
        derivationConfidence: 'unresolved',
        limitations: [
          'Non-integer numeric domain — epsilon/increment not invented',
        ],
      }),
    ];
  }

  const out: DerivedGapScenario[] = [];
  const { subject, op, value } = bound;

  if (op === '>=') {
    out.push(
      boundaryScenario(rule, layer, subject, value, 'min-inclusive', 'accepted', `>= ${value}`),
      boundaryScenario(rule, layer, subject, value - 1, 'min-exclusive', 'rejected', `just below ${value}`),
    );
  } else if (op === '>') {
    out.push(
      boundaryScenario(rule, layer, subject, value + 1, 'min-exclusive', 'accepted', `just above ${value}`),
      boundaryScenario(rule, layer, subject, value, 'exact', 'rejected', `exact exclusive bound ${value}`),
    );
  } else if (op === '<=') {
    out.push(
      boundaryScenario(rule, layer, subject, value, 'max-inclusive', 'accepted', `<= ${value}`),
      boundaryScenario(rule, layer, subject, value + 1, 'max-exclusive', 'rejected', `just above ${value}`),
    );
  } else if (op === '<') {
    out.push(
      boundaryScenario(rule, layer, subject, value - 1, 'max-exclusive', 'accepted', `just below ${value}`),
      boundaryScenario(rule, layer, subject, value, 'exact', 'rejected', `exact exclusive bound ${value}`),
    );
  }
  return out;
}

function boundaryScenario(
  rule: BusinessRuleRecord,
  layer: GapLayerKind,
  subject: string,
  value: number,
  boundaryKind: DerivedGapScenario['boundaryKind'],
  polarity: 'accepted' | 'rejected',
  label: string,
): DerivedGapScenario {
  return baseScenario({
    origin: 'observed-business-rule',
    authority: 'observed-implementation',
    derivationMethod: 'numeric-boundary',
    title: `${rule.id}: ${subject}=${value} (${label})`,
    rule,
    layer,
    input: `${subject}=${value}`,
    conditionSubject: subject,
    conditionKind: 'numeric-bound',
    conditionValue: String(value),
    boundaryKind,
    expectedOrObservedOutcome:
      polarity === 'accepted'
        ? rule.observedOutcome ?? 'accepted'
        : rule.rejectionOutcome ?? 'rejected',
    rejectedOutcome: polarity === 'rejected' ? rule.rejectionOutcome : undefined,
    derivationConfidence: 'high',
  });
}

function fromHumanAuthoredScenario(scenario: TestScenarioRecord): DerivedGapScenario {
  return {
    id: gapScenarioId({
      origin: 'human-authored-test-scenario',
      title: scenario.title,
      relatedBusinessRuleIds: scenario.relatedBusinessRuleIds,
      relatedRequirementIds: scenario.relatedRequirementIds,
      input: scenario.input,
      outcome: scenario.expectedOutcome,
      layer: 'unknown',
    }),
    title: scenario.title,
    origin: 'human-authored-test-scenario',
    authority: 'test-authored',
    derivationMethod: 'human-authored-scenario',
    relatedBusinessRuleIds: scenario.relatedBusinessRuleIds,
    relatedRequirementIds: scenario.relatedRequirementIds,
    relatedFeatureIds: [],
    relatedApiOperations: [],
    actor: scenario.actor,
    preconditions: scenario.preconditions ?? [],
    input: scenario.input,
    trigger: scenario.trigger,
    expectedOrObservedOutcome: scenario.expectedOutcome,
    rejectedOutcome: scenario.rejectedOutcome,
    layer: 'unknown',
    complementaryInvented: false,
    derivationConfidence: 'medium',
    evidenceIds: scenario.relatedImplementationEvidenceIds,
    analysisLimitations: [
      ...(scenario.analysisLimitations ?? []),
      'Human-authored scenario is not an approved requirement',
    ],
    normativeStatus: 'not-a-requirement',
    satisfactionClaim: 'unverified',
  };
}

function baseScenario(input: {
  origin: GapScenarioOrigin;
  authority: GapScenarioAuthority;
  derivationMethod: GapDerivationMethod;
  title: string;
  rule?: BusinessRuleRecord;
  requirement?: ApprovedRequirement;
  layer: GapLayerKind;
  actor?: string;
  preconditions?: readonly string[];
  input?: string;
  trigger?: string;
  expectedOrObservedOutcome?: string;
  rejectedOutcome?: string;
  conditionSubject?: string;
  conditionKind?: string;
  conditionValue?: string;
  conditionRaw?: string;
  boundaryKind?: DerivedGapScenario['boundaryKind'];
  derivationConfidence: DerivedGapScenario['derivationConfidence'];
  limitations?: readonly string[];
  evidenceIds?: readonly string[];
}): DerivedGapScenario {
  const relatedBusinessRuleIds = input.rule ? [input.rule.id] : input.requirement?.businessRuleIds ?? [];
  const relatedRequirementIds = input.requirement ? [input.requirement.id] : [];
  const relatedFeatureIds = input.rule?.featureIds ?? input.requirement?.featureIds ?? [];
  return {
    id: gapScenarioId({
      origin: input.origin,
      title: input.title,
      relatedBusinessRuleIds,
      relatedRequirementIds,
      requirementRevision: input.requirement?.revision,
      input: input.input,
      outcome: input.expectedOrObservedOutcome,
      layer: input.layer,
      actor: input.actor ?? input.rule?.actor ?? input.requirement?.actors?.[0],
      conditionKind: input.conditionKind,
      conditionValue: input.conditionValue,
    }),
    title: input.title,
    origin: input.origin,
    authority: input.authority,
    derivationMethod: input.derivationMethod,
    relatedBusinessRuleIds,
    relatedRequirementIds,
    relatedRequirementRevision: input.requirement?.revision,
    relatedFeatureIds,
    relatedApiOperations: [],
    actor: input.actor ?? input.rule?.actor ?? input.requirement?.actors?.[0],
    preconditions: input.preconditions ?? input.rule?.preconditions ?? input.requirement?.preconditions ?? [],
    input: input.input,
    trigger: input.trigger ?? input.rule?.trigger ?? input.requirement?.trigger,
    expectedOrObservedOutcome: input.expectedOrObservedOutcome,
    rejectedOutcome: input.rejectedOutcome,
    conditionSubject: input.conditionSubject,
    conditionKind: input.conditionKind,
    conditionValue: input.conditionValue,
    conditionRaw: input.conditionRaw,
    boundaryKind: input.boundaryKind,
    layer: input.layer,
    complementaryInvented: false,
    derivationConfidence: input.derivationConfidence,
    evidenceIds: input.evidenceIds ?? input.rule?.evidenceIds ?? [],
    analysisLimitations: [
      ...(input.limitations ?? []),
      ...(input.rule?.analysisLimitations ?? []),
      'Derived scenario is not an approved requirement and is never auto-promoted',
    ],
    normativeStatus: 'not-a-requirement',
    satisfactionClaim: 'unverified',
  };
}

export function gapScenarioId(input: {
  origin: string;
  title: string;
  relatedBusinessRuleIds: readonly string[];
  relatedRequirementIds: readonly string[];
  requirementRevision?: number;
  input?: string;
  outcome?: string;
  layer: string;
  actor?: string;
  conditionKind?: string;
  conditionValue?: string;
}): string {
  const key = [
    'gap-scenario',
    norm(input.origin),
    norm(input.title),
    ...[...input.relatedBusinessRuleIds].map(norm).sort(),
    ...[...input.relatedRequirementIds].map(norm).sort(),
    input.requirementRevision === undefined ? '' : String(input.requirementRevision),
    norm(input.input ?? ''),
    norm(input.outcome ?? ''),
    norm(input.layer),
    norm(input.actor ?? ''),
    norm(input.conditionKind ?? ''),
    norm(input.conditionValue ?? ''),
  ].join('\0');
  return `gscene:${createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16)}`;
}

function deduplicateScenarios(
  scenarios: readonly DerivedGapScenario[],
): DerivedGapScenario[] {
  const byId = new Map<string, DerivedGapScenario>();
  for (const s of scenarios) {
    const existing = byId.get(s.id);
    if (!existing) {
      byId.set(s.id, s);
      continue;
    }
    // Preserve multiple source references when equivalent — merge ids only.
    byId.set(s.id, {
      ...existing,
      relatedBusinessRuleIds: uniq([
        ...existing.relatedBusinessRuleIds,
        ...s.relatedBusinessRuleIds,
      ]),
      relatedRequirementIds: uniq([
        ...existing.relatedRequirementIds,
        ...s.relatedRequirementIds,
      ]),
      relatedFeatureIds: uniq([...existing.relatedFeatureIds, ...s.relatedFeatureIds]),
      evidenceIds: uniq([...existing.evidenceIds, ...s.evidenceIds]),
      analysisLimitations: uniq([
        ...existing.analysisLimitations,
        ...s.analysisLimitations,
      ]),
    });
  }
  // Do not merge frontend/backend, different actors, different outcomes, or mock vs persistence.
  return [...byId.values()];
}

function sortScenarios(scenarios: readonly DerivedGapScenario[]): DerivedGapScenario[] {
  return [...scenarios].sort((a, b) => a.id.localeCompare(b.id));
}

function inferLayer(rule: BusinessRuleRecord): GapLayerKind {
  const text = `${rule.description} ${(rule.analysisLimitations ?? []).join(' ')}`.toLowerCase();
  if (text.includes('frontend') || text.includes('ui ') || text.includes('button')) {
    return 'frontend';
  }
  if (text.includes('mock')) return 'mock-interaction';
  if (text.includes('persist')) return 'persistence';
  if (text.includes('api') || text.includes('http')) return 'api-contract';
  if (rule.category === 'persistence-constraint') return 'persistence';
  if (
    rule.category === 'authorization' ||
    rule.category === 'ownership' ||
    rule.category === 'state-transition'
  ) {
    return 'backend';
  }
  return 'unknown';
}

function isRequiredField(condition: StructuredCondition): boolean {
  const subject = (condition.subject ?? '').toLowerCase();
  const value = (condition.value ?? '').toLowerCase();
  const raw = (condition.raw ?? '').toLowerCase();
  if (condition.kind === 'truthy' && /required|present|non.?empty/.test(subject)) return true;
  if (condition.kind === 'falsy' && /empty|missing|null/.test(subject)) return true;
  if (/required|non.?empty|must be present/.test(raw)) return true;
  if (condition.kind === 'not-equals' && (value === '' || value === 'null' || value === 'undefined')) {
    return true;
  }
  return false;
}

function parseNumericBound(
  raw: string,
): { subject: string; op: string; value: number; integer: boolean } | undefined {
  const m = raw.trim().match(/^([\w.]+)\s*(<=|>=|<|>)\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return undefined;
  const value = Number(m[3]);
  if (!Number.isFinite(value)) return undefined;
  const integer = Number.isInteger(value) && !m[3]!.includes('.');
  return { subject: m[1]!, op: m[2]!, value, integer };
}

function looksLikeDecimalBound(raw: string): boolean {
  return /^([\w.]+)\s*(<=|>=|<|>)\s*-?\d+\.\d+$/.test(raw.trim());
}

function parseMembership(raw: string): { subject: string; values: string[] } | undefined {
  const m = raw.match(/^([\w.]+)\s+in\s*\(([^)]+)\)$/i);
  if (!m) return undefined;
  const values = m[2]!
    .split(',')
    .map((v) => v.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
  if (values.length === 0) return undefined;
  return { subject: m[1]!, values };
}

function parseBooleanCombo(
  raw: string,
): { op: 'and' | 'or'; parts: string[] } | undefined {
  const andParts = raw.split(/\s+and\s+/i).map((p) => p.trim()).filter(Boolean);
  if (andParts.length >= 2 && !/\s+or\s+/i.test(raw)) {
    return { op: 'and', parts: andParts };
  }
  const orParts = raw.split(/\s+or\s+/i).map((p) => p.trim()).filter(Boolean);
  if (orParts.length >= 2 && !/\s+and\s+/i.test(raw)) {
    return { op: 'or', parts: orParts };
  }
  return undefined;
}

function uniq(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}
