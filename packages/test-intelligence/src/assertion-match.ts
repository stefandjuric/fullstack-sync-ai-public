import type {
  DerivedGapScenario,
  GapEvidenceDimension,
  GapLayerKind,
  ScenarioAssertionMatch,
  ScenarioEvidenceAssessment,
  TestGapClassification,
} from './gap-types.js';
import type {
  TestAssertionRecord,
  TestAssociationRecord,
  TestCaseRecord,
  TestSubjectReference,
} from './types.js';

export interface CandidateBundle {
  readonly testCase: TestCaseRecord;
  readonly associations: readonly TestAssociationRecord[];
  readonly assertions: readonly TestAssertionRecord[];
  readonly subjects: readonly TestSubjectReference[];
}

/**
 * Compare a derived scenario against candidate test/assertion evidence.
 * Matching outcome without relevant input is only partial — never a full match.
 */
export function assessScenarioEvidence(
  scenario: DerivedGapScenario,
  candidates: readonly CandidateBundle[],
  options?: {
    readonly incompleteDiscovery?: boolean;
    readonly unsupportedFramework?: boolean;
  },
): ScenarioEvidenceAssessment {
  if (scenario.derivationConfidence === 'unresolved') {
    return assessment(scenario, 'UNRESOLVED_SCENARIO', [], {
      reasons: [
        'Scenario derivation unresolved — comparison not claimed as covered or uncovered',
        ...scenario.analysisLimitations,
      ],
      limitations: scenario.analysisLimitations,
    });
  }

  if (scenario.derivationMethod === 'unsupported-semantics') {
    return assessment(scenario, 'UNSUPPORTED_SEMANTIC_COMPARISON', [], {
      reasons: ['Unsupported semantic comparison for derived scenario'],
      limitations: scenario.analysisLimitations,
    });
  }

  if (scenario.origin === 'approved-natural-language-requirement') {
    return assessment(scenario, 'UNSUPPORTED_SEMANTIC_COMPARISON', [], {
      reasons: [
        'Natural-language-only requirement is not machine-verifiable without structured evidence',
      ],
      limitations: scenario.analysisLimitations,
    });
  }

  if (options?.incompleteDiscovery) {
    return assessment(scenario, 'INSUFFICIENT_TEST_DISCOVERY', [], {
      reasons: [
        'Test discovery incomplete — missing analyzer output is not proof that tests are missing',
      ],
      limitations: [
        'Do not treat incomplete discovery as confirmed missing tests',
        ...scenario.analysisLimitations,
      ],
    });
  }

  if (options?.unsupportedFramework) {
    return assessment(scenario, 'INSUFFICIENT_TEST_DISCOVERY', [], {
      reasons: ['Unsupported test framework in scope — inventory may be incomplete'],
      limitations: scenario.analysisLimitations,
    });
  }

  if (candidates.length === 0) {
    return assessment(scenario, 'NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE', [], {
      reasons: [
        'No candidate tests associated with this scenario within analyzed scope',
        'Absence of evidence in analyzed scope is not a global claim that no test exists',
      ],
      limitations: scenario.analysisLimitations,
    });
  }

  const matches: ScenarioAssertionMatch[] = [];
  const ambiguous = candidates.some((c) =>
    c.associations.some((a) => a.classification === 'AMBIGUOUS'),
  );

  for (const candidate of candidates) {
    const structuralOnly =
      candidate.assertions.length === 0 ||
      candidate.associations.every(
        (a) =>
          a.behavioralEvidenceKind === 'structural-only' ||
          a.relationshipType === 'invokes-symbol' ||
          a.relationshipType === 'renders-component' ||
          a.relationshipType === 'related-to-feature',
      );

    if (structuralOnly && candidate.assertions.length === 0) {
      matches.push({
        assertionId: '',
        testCaseId: candidate.testCase.id,
        associationId: candidate.associations[0]?.id,
        matchedDimensions: [],
        missingDimensions: missingAllRelevant(scenario),
        inputSupported: false,
        outcomeSupported: false,
        conflictDetected: false,
        notes: [
          'Structural association only — test name / invoke link is not scenario verification',
        ],
        evidenceIds: candidate.associations.flatMap((a) => a.evidenceIds),
        freshness: freshnessOf(candidate.associations),
        originalSourceSnapshotId: candidate.associations[0]?.originalSourceSnapshotId,
        layer: inferTestLayer(candidate),
        structuralOnly: true,
      });
      continue;
    }

    for (const assertion of candidate.assertions) {
      matches.push(
        matchAssertion(scenario, assertion, candidate),
      );
    }
  }

  const meaningful = matches.filter((m) => m.assertionId !== '' || m.structuralOnly);
  const conflicts = meaningful.filter((m) => m.conflictDetected);
  const fullMatches = meaningful.filter(
    (m) =>
      !m.conflictDetected &&
      !m.structuralOnly &&
      m.inputSupported &&
      m.outcomeSupported &&
      m.missingDimensions.length === 0,
  );
  const partials = meaningful.filter(
    (m) =>
      !m.conflictDetected &&
      !m.structuralOnly &&
      !fullMatches.includes(m) &&
      (m.inputSupported || m.outcomeSupported || m.matchedDimensions.length > 0),
  );
  const structural = meaningful.filter((m) => m.structuralOnly);
  const stale = meaningful.filter(
    (m) => m.freshness === 'stale' || m.freshness === 'historical',
  );

  if (ambiguous && fullMatches.length === 0 && conflicts.length === 0) {
    return assessment(scenario, 'AMBIGUOUS_ASSOCIATION', meaningful, {
      reasons: ['Ambiguous subject association prevents confident scenario evidence claims'],
      matchingAssertionIds: [],
      partialAssertionIds: partials.map((m) => m.assertionId).filter(Boolean),
      conflictingAssertionIds: [],
    });
  }

  // Conflicting expectations are always surfaced for human review (neither side rewritten),
  // even when other assertions also match the scenario.
  if (conflicts.length > 0) {
    return assessment(scenario, 'CONFLICTING_TEST_EXPECTATION', meaningful, {
      reasons: [
        ...conflicts.flatMap((c) => c.notes),
        ...(fullMatches.length > 0
          ? ['Other assertions also match; conflict retained without auto-correction']
          : []),
      ],
      matchingAssertionIds: fullMatches.map((m) => m.assertionId).filter(Boolean),
      partialAssertionIds: partials.map((m) => m.assertionId).filter(Boolean),
      conflictingAssertionIds: conflicts.map((m) => m.assertionId).filter(Boolean),
      missingEvidenceDimensions: uniqDims(conflicts.flatMap((c) => c.missingDimensions)),
    });
  }

  if (stale.length > 0 && fullMatches.every((m) => m.freshness !== 'current')) {
    return assessment(scenario, 'STALE_EVIDENCE', meaningful, {
      reasons: [
        'Relevant assertion evidence is historical/stale — not presented as current',
      ],
      matchingAssertionIds: fullMatches.map((m) => m.assertionId).filter(Boolean),
      partialAssertionIds: partials.map((m) => m.assertionId).filter(Boolean),
      conflictingAssertionIds: conflicts.map((m) => m.assertionId).filter(Boolean),
    });
  }

  // Layer boundary: frontend/mock evidence cannot eliminate backend/persistence gaps
  if (scenario.layer === 'backend' || scenario.layer === 'persistence') {
    const backendEvidence = fullMatches.filter(
      (m) => m.layer === 'backend' || m.layer === 'persistence' || m.layer === 'api-contract',
    );
    const uiOrMockOnly =
      fullMatches.length > 0 &&
      backendEvidence.length === 0 &&
      fullMatches.every((m) => m.layer === 'frontend' || m.layer === 'mock-interaction' || m.mockOnly);
    if (uiOrMockOnly) {
      return assessment(scenario, 'PARTIAL_SCENARIO_EVIDENCE', meaningful, {
        reasons: [
          scenario.layer === 'persistence'
            ? 'Mock interaction evidence does not prove persistence verification'
            : 'Frontend/UI or mock evidence does not prove backend enforcement',
        ],
        matchingAssertionIds: [],
        partialAssertionIds: fullMatches.map((m) => m.assertionId).filter(Boolean),
        conflictingAssertionIds: [],
        missingEvidenceDimensions:
          scenario.layer === 'persistence'
            ? ['persistence']
            : ['backend-enforcement'],
      });
    }
  }

  if (fullMatches.length > 0) {
    return assessment(scenario, 'MATCHING_STATIC_ASSERTION_EVIDENCE', meaningful, {
      reasons: [
        'Static assertion evidence matches scenario input and outcome dimensions',
        'Matching static assertion evidence does not mean the test passed',
      ],
      matchingAssertionIds: fullMatches.map((m) => m.assertionId).filter(Boolean),
      partialAssertionIds: partials.map((m) => m.assertionId).filter(Boolean),
      conflictingAssertionIds: conflicts.map((m) => m.assertionId).filter(Boolean),
    });
  }

  if (partials.length > 0) {
    return assessment(scenario, 'PARTIAL_SCENARIO_EVIDENCE', meaningful, {
      reasons: [
        'Existing tests verify only part of the scenario',
        ...partials.flatMap((p) => p.notes),
      ],
      matchingAssertionIds: [],
      partialAssertionIds: partials.map((m) => m.assertionId).filter(Boolean),
      conflictingAssertionIds: [],
      missingEvidenceDimensions: uniqDims(partials.flatMap((p) => p.missingDimensions)),
    });
  }

  if (structural.length > 0) {
    return assessment(scenario, 'STRUCTURAL_TEST_ASSOCIATION_ONLY', meaningful, {
      reasons: [
        'Candidate tests are only structurally associated — not scenario verification evidence',
      ],
      matchingAssertionIds: [],
      partialAssertionIds: [],
      conflictingAssertionIds: [],
      missingEvidenceDimensions: missingAllRelevant(scenario),
    });
  }

  return assessment(scenario, 'POTENTIAL_TEST_GAP', meaningful, {
    reasons: [
      'Candidate tests exist but no matching or partial assertion evidence for this scenario',
      'A potential test gap does not mean a defect exists',
    ],
    matchingAssertionIds: [],
    partialAssertionIds: [],
    conflictingAssertionIds: [],
    missingEvidenceDimensions: missingAllRelevant(scenario),
  });
}

function matchAssertion(
  scenario: DerivedGapScenario,
  assertion: TestAssertionRecord,
  candidate: CandidateBundle,
): ScenarioAssertionMatch {
  const association = candidate.associations.find((a) => a.assertionId === assertion.id)
    ?? candidate.associations[0];
  const matched: GapEvidenceDimension[] = [];
  const missing: GapEvidenceDimension[] = [];
  const notes: string[] = [];

  const inputSupported = inputMatches(scenario, assertion, candidate);
  const outcomeSupported = outcomeMatches(scenario, assertion);

  if (inputSupported) matched.push('input');
  else if (scenario.input || scenario.conditionValue) missing.push('input');

  if (outcomeSupported) {
    matched.push('outcome');
    if (assertion.expectedHttpStatus !== undefined) matched.push('http-status');
    if (assertion.expectedException) matched.push('exception');
    if (assertion.expectedState) matched.push('state');
  } else {
    missing.push('outcome');
  }

  if (scenario.actor && !actorMatches(scenario, assertion, candidate)) {
    missing.push('actor');
  } else if (scenario.actor) {
    matched.push('actor');
  }

  const layer = inferAssertionLayer(assertion, candidate);
  const mockOnly =
    assertion.category === 'mock-interaction' ||
    Boolean(assertion.expectedMockInteraction) ||
    layer === 'mock-interaction';

  if (mockOnly) {
    matched.push('mock-boundary');
    if (scenario.layer === 'persistence') missing.push('persistence');
    if (scenario.layer === 'backend') missing.push('backend-enforcement');
  }

  if (assertion.category === 'ui-behavior' || assertion.expectedUiBehavior) {
    if (scenario.layer === 'backend') missing.push('backend-enforcement');
  }

  if (scenario.layer === 'backend' && layer === 'frontend') {
    missing.push('backend-enforcement');
  }

  const paramKnown =
    candidate.testCase.parameterized?.caseCountKnown !== undefined &&
    !candidate.testCase.parameterized.unresolvedReason;
  if (candidate.testCase.parameterized?.isParameterized) {
    if (paramKnown && inputSupported) matched.push('parameter-row');
    else if (candidate.testCase.parameterized.unresolvedReason) {
      missing.push('parameter-row');
      notes.push(
        'Dynamic parameterized rows unresolved — cannot assume all relevant values are included',
      );
    }
  }

  let conflictDetected = false;
  let conflictKind: ScenarioAssertionMatch['conflictKind'];
  if (inputSupported && outcomeConflicts(scenario, assertion)) {
    conflictDetected = true;
    conflictKind =
      scenario.authority === 'approved-expectation'
        ? 'approved-vs-test'
        : scenario.authority === 'observed-implementation'
          ? 'observed-vs-test'
          : 'potential-incomplete';
    notes.push(
      conflictKind === 'approved-vs-test'
        ? 'Assertion expectation conflicts with approved structured criterion (neither auto-rewritten)'
        : 'Assertion expectation diverges from observed implementation outcome (neither auto-rewritten)',
    );
  } else if (!inputSupported && outcomeSupported) {
    notes.push(
      'Matching outcome assertion with unsupported/incorrect scenario input is not a scenario match',
    );
  } else if (inputSupported && !outcomeSupported) {
    notes.push('Matching input without relevant outcome assertion — partial evidence');
  }

  // Stale freshness preserved; never relabeled as current.
  const freshness = association?.freshness ?? 'unknown';

  return {
    assertionId: assertion.id,
    testCaseId: candidate.testCase.id,
    associationId: association?.id,
    matchedDimensions: uniqDims(matched),
    missingDimensions: uniqDims(missing),
    inputSupported,
    outcomeSupported,
    conflictDetected,
    conflictKind,
    notes,
    evidenceIds: uniq([
      ...assertion.evidenceIds,
      ...(association?.evidenceIds ?? []),
    ]),
    freshness,
    originalSourceSnapshotId: association?.originalSourceSnapshotId,
    layer,
    parameterizedRowKnown: paramKnown,
    mockOnly,
    structuralOnly: false,
  };
}

function inputMatches(
  scenario: DerivedGapScenario,
  assertion: TestAssertionRecord,
  candidate: CandidateBundle,
): boolean {
  const value =
    scenario.conditionValue !== undefined && scenario.conditionValue !== ''
      ? norm(scenario.conditionValue)
      : undefined;
  const input = scenario.input ? norm(scenario.input) : undefined;
  const raw = scenario.conditionRaw ? norm(scenario.conditionRaw) : undefined;
  if (!value && !input && !raw) return false;

  const haystacks = [
    assertion.expectedValueOrCondition,
    assertion.actualExpression,
    assertion.expectedState,
    assertion.target,
    assertion.expectedUiBehavior,
    ...(candidate.testCase.parameterized?.parameterNames ?? []),
  ]
    .filter(Boolean)
    .map((s) => norm(s!));

  // Test name alone is never sufficient — require assertion/operand evidence.
  if (haystacks.length === 0) return false;

  const discriminant = value ?? (input?.includes('=') ? norm(input.split('=').slice(1).join('=')) : undefined);

  if (discriminant) {
    // Require the discriminating value to appear in assertion operands — not a bare subject token.
    return haystacks.some((h) => valueAppears(h, discriminant) || (input !== undefined && h === input));
  }

  const needles = [input, raw].filter(Boolean) as string[];
  return needles.some((n) => haystacks.some((h) => h === n || h.includes(n)));
}

/** True when `value` appears as a selective token in `hay`, not merely as a short substring subject. */
function valueAppears(hay: string, value: string): boolean {
  if (!value) return false;
  if (value === 'empty') {
    return (
      hay === 'empty' ||
      hay.includes('=empty') ||
      /(^|[^a-z])empty([^a-z]|$)/.test(hay)
    ) && !hay.includes('non-empty');
  }
  if (value === 'non-empty') return hay.includes('non-empty');
  if (hay === value) return true;
  if (hay.includes(`=${value}`)) return true;
  if (hay.includes(` ${value}`) || hay.includes(`${value} `)) return true;
  if (hay.startsWith(`${value} `) || hay.endsWith(` ${value}`)) return true;
  // Numeric / enum tokens
  if (/\d/.test(value) || value.length >= 4) {
    return hay.endsWith(value) || hay.includes(value);
  }
  return false;
}

function outcomeMatches(
  scenario: DerivedGapScenario,
  assertion: TestAssertionRecord,
): boolean {
  const expected = [
    scenario.expectedOrObservedOutcome,
    scenario.rejectedOutcome,
  ]
    .filter(Boolean)
    .map((s) => norm(s!));
  if (expected.length === 0) return false;

  const observed = [
    assertion.expectedValueOrCondition,
    assertion.expectedException,
    assertion.expectedState,
    assertion.expectedSideEffect,
    assertion.expectedHttpStatus !== undefined
      ? String(assertion.expectedHttpStatus)
      : undefined,
    assertion.expectedResponseShape,
    assertion.expectedUiBehavior,
  ]
    .filter(Boolean)
    .map((s) => norm(s!));

  return expected.some((e) =>
    observed.some((o) => o.includes(e) || e.includes(o) || tokensOverlap(e, o)),
  );
}

function outcomeConflicts(
  scenario: DerivedGapScenario,
  assertion: TestAssertionRecord,
): boolean {
  const scenarioOutcome = norm(
    scenario.expectedOrObservedOutcome ?? scenario.rejectedOutcome ?? '',
  );
  if (!scenarioOutcome) return false;
  const assertionOutcome = norm(
    assertion.expectedValueOrCondition ??
      assertion.expectedState ??
      (assertion.expectedHttpStatus !== undefined
        ? String(assertion.expectedHttpStatus)
        : '') ??
      '',
  );
  if (!assertionOutcome) return false;

  // Explicit opposite polarity markers
  const accept = /accept|success|ok|true|allow|200|201|204/;
  const reject = /reject|fail|false|deny|forbid|400|401|403|404|error|throw/;
  const scenarioAccept = accept.test(scenarioOutcome);
  const scenarioReject = reject.test(scenarioOutcome);
  const assertionAccept = accept.test(assertionOutcome);
  const assertionReject = reject.test(assertionOutcome);

  if (scenarioAccept && assertionReject) return true;
  if (scenarioReject && assertionAccept) return true;

  if (
    scenario.conditionValue &&
    assertion.expectedState &&
    norm(scenario.conditionValue) !== norm(assertion.expectedState) &&
    scenario.conditionSubject &&
    /status|state/.test(norm(scenario.conditionSubject))
  ) {
    // Same dimension, different literal — potential conflict when input also matches
    return true;
  }
  return false;
}

function actorMatches(
  scenario: DerivedGapScenario,
  assertion: TestAssertionRecord,
  candidate: CandidateBundle,
): boolean {
  if (!scenario.actor) return true;
  const actor = norm(scenario.actor);
  const hay = [
    assertion.actualExpression,
    assertion.expectedValueOrCondition,
    assertion.target,
    candidate.testCase.name,
  ]
    .filter(Boolean)
    .map((s) => norm(s!));
  return hay.some((h) => h.includes(actor));
}

function assessment(
  scenario: DerivedGapScenario,
  classification: TestGapClassification,
  matches: readonly ScenarioAssertionMatch[],
  extra: {
    reasons: readonly string[];
    limitations?: readonly string[];
    matchingAssertionIds?: readonly string[];
    partialAssertionIds?: readonly string[];
    conflictingAssertionIds?: readonly string[];
    missingEvidenceDimensions?: readonly GapEvidenceDimension[];
  },
): ScenarioEvidenceAssessment {
  const freshness = combineFreshness(matches.map((m) => m.freshness));
  return {
    scenarioId: scenario.id,
    classification,
    candidateTestCaseIds: uniq(matches.map((m) => m.testCaseId)),
    candidateAssociationIds: uniq(
      matches.map((m) => m.associationId).filter((x): x is string => Boolean(x)),
    ),
    assertionMatches: matches,
    matchingAssertionIds: extra.matchingAssertionIds ?? [],
    partialAssertionIds: extra.partialAssertionIds ?? [],
    conflictingAssertionIds: extra.conflictingAssertionIds ?? [],
    missingEvidenceDimensions: extra.missingEvidenceDimensions ?? [],
    reasons: extra.reasons,
    limitations: extra.limitations ?? scenario.analysisLimitations,
    freshness,
    satisfactionClaim: 'unverified',
    executionStatusClaim: null,
  };
}

function missingAllRelevant(scenario: DerivedGapScenario): GapEvidenceDimension[] {
  const dims: GapEvidenceDimension[] = ['input', 'outcome'];
  if (scenario.actor) dims.push('actor');
  if (scenario.layer === 'backend') dims.push('backend-enforcement');
  if (scenario.layer === 'persistence') dims.push('persistence');
  return dims;
}

function inferTestLayer(candidate: CandidateBundle): GapLayerKind {
  if (
    candidate.assertions.some(
      (a) => a.category === 'mock-interaction' || a.expectedMockInteraction,
    )
  ) {
    return 'mock-interaction';
  }
  if (candidate.assertions.some((a) => a.category === 'ui-behavior' || a.expectedUiBehavior)) {
    return 'frontend';
  }
  if (
    candidate.subjects.some(
      (s) =>
        s.kind === 'backend-service' ||
        s.kind === 'aspnet-endpoint' ||
        s.canonicalId.includes('handler:') ||
        s.canonicalId.includes('service:'),
    )
  ) {
    return 'backend';
  }
  if (candidate.subjects.some((s) => s.kind === 'api-operation' || Boolean(s.apiOperation))) {
    return 'api-contract';
  }
  if (candidate.subjects.some((s) => s.kind === 'persistence-behavior')) {
    return 'persistence';
  }
  if (
    candidate.subjects.some(
      (s) =>
        s.kind === 'react-component' ||
        s.kind === 'react-hook' ||
        s.canonicalId.includes('component:') ||
        s.canonicalId.includes('hook:'),
    )
  ) {
    return 'frontend';
  }
  return 'unknown';
}

function inferAssertionLayer(
  assertion: TestAssertionRecord,
  candidate: CandidateBundle,
): GapLayerKind {
  if (assertion.category === 'mock-interaction' || assertion.expectedMockInteraction) {
    return 'mock-interaction';
  }
  if (assertion.category === 'ui-behavior' || assertion.expectedUiBehavior) {
    return 'frontend';
  }
  if (assertion.category === 'http-status' || assertion.expectedHttpStatus !== undefined) {
    return 'api-contract';
  }
  return inferTestLayer(candidate);
}

function freshnessOf(
  associations: readonly TestAssociationRecord[],
): ScenarioAssertionMatch['freshness'] {
  if (associations.some((a) => a.freshness === 'historical')) return 'historical';
  if (associations.some((a) => a.freshness === 'stale')) return 'stale';
  if (associations.some((a) => a.freshness === 'current')) return 'current';
  return 'unknown';
}

function combineFreshness(
  values: readonly ScenarioAssertionMatch['freshness'][],
): ScenarioEvidenceAssessment['freshness'] {
  if (values.length === 0) return 'unknown';
  const set = new Set(values);
  if (set.size === 1) return values[0]!;
  return 'mixed';
}

function tokensOverlap(a: string, b: string): boolean {
  const ta = new Set(a.split(/[^a-z0-9]+/).filter((t) => t.length > 1));
  const tb = b.split(/[^a-z0-9]+/).filter((t) => t.length > 1);
  return tb.some((t) => ta.has(t));
}

function uniq(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function uniqDims(values: readonly GapEvidenceDimension[]): GapEvidenceDimension[] {
  return [...new Set(values)];
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}
