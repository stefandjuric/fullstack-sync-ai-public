import { createHash } from 'node:crypto';
import type {
  FrontendAssertionObservation,
  FrontendTestFileObservation,
} from '@fssync/react-analyzer';
import type { RoslynAnalyzerResponse } from '@fssync/core';
import type { EvidenceReference } from '@fssync/docs';
import {
  COMPATIBLE_DOCUMENTATION_SCHEMA_VERSION,
  COMPATIBLE_GRAPH_SCHEMA_VERSION,
  COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION,
  TEST_INTELLIGENCE_SCHEMA_VERSION,
} from './schema-version.js';
import { F10_2_FRAMEWORK_SUPPORT_MATRIX } from './framework-support.js';
import {
  testAssertionLogicalId,
  testCaseLogicalId,
  testCaseLogicalKey,
  testEvidenceLinkLogicalId,
  testSuiteLogicalId,
} from './identity.js';
import { extractHttpOperationsFromText } from './http-route-evidence.js';
import type {
  AssertionCategory,
  AssertionPolarity,
  TestAnalysisDiagnostic,
  TestAssertionRecord,
  TestCaseRecord,
  TestEvidenceReference,
  TestFrameworkId,
  TestFrameworkReference,
  TestIntelligenceArtifact,
  TestIntelligenceSnapshot,
  TestInvocationObservation,
  TestLifecycleObservation,
  TestSuiteRecord,
} from './types.js';

export interface NormalizeDiscoveryInput {
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly frontendObservations?: readonly FrontendTestFileObservation[];
  readonly roslynTests?: RoslynAnalyzerResponse['tests'];
  /** Optional graph node ids keyed by `file:Class.Method` or frontend logical hints. */
  readonly graphNodeIdsByKey?: ReadonlyMap<string, string>;
}

function sha16(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 16);
}

function mapFrameworkId(raw: string): TestFrameworkId {
  const n = raw.trim().toLowerCase();
  if (n === 'vitest') return 'vitest';
  if (n === 'jest') return 'jest';
  if (n === 'react-testing-library' || n === 'rtl') return 'react-testing-library';
  if (n === 'xunit') return 'xunit';
  if (n === 'nunit') return 'nunit';
  if (n === 'mstest') return 'mstest';
  if (n === 'playwright') return 'playwright';
  if (n === 'unsupported') return 'unsupported';
  return 'unknown';
}

function mapAssertionCategory(raw: string): AssertionCategory {
  const allowed: AssertionCategory[] = [
    'equality',
    'truthiness',
    'exception',
    'http-status',
    'response-shape',
    'state',
    'side-effect',
    'mock-interaction',
    'ui-behavior',
    'authorization',
    'validation',
    'other',
    'unresolved',
    'unsupported',
  ];
  return (allowed.includes(raw as AssertionCategory) ? raw : 'unresolved') as AssertionCategory;
}

function mapPolarity(raw: string): AssertionPolarity {
  if (raw === 'positive' || raw === 'negative') return raw;
  return 'unknown';
}

/**
 * Convert analyzer observations into a validated-ready TestIntelligenceSnapshot.
 * Does not execute tests, mutate requirements, or emit PASSED/FAILED.
 */
export function normalizeObservationsToSnapshot(
  input: NormalizeDiscoveryInput,
): TestIntelligenceSnapshot {
  const suites: TestSuiteRecord[] = [];
  const testCases: TestCaseRecord[] = [];
  const assertions: TestAssertionRecord[] = [];
  const evidence: EvidenceReference[] = [];
  const evidenceLinks: TestEvidenceReference[] = [];
  const diagnostics: TestAnalysisDiagnostic[] = [];
  const lifecycleObservations: TestLifecycleObservation[] = [];
  const invocationObservations: TestInvocationObservation[] = [];
  const frameworkIds = new Set<TestFrameworkId>();

  const suiteIdByLocal = new Map<string, string>();
  const testIdByLocal = new Map<string, string>();

  for (const fileObs of input.frontendObservations ?? []) {
    for (const fw of fileObs.frameworks) {
      frameworkIds.add(mapFrameworkId(fw.id));
    }
    for (const d of fileObs.diagnostics) {
      diagnostics.push({
        id: `tdiag:${sha16([d.code, fileObs.file, d.message].join('\0'))}`,
        severity: d.severity,
        code: d.code,
        message: d.message,
      });
    }

    const primaryFw = pickPrimaryFrontendFramework(fileObs);

    for (const suite of fileObs.suites) {
      const id = testSuiteLogicalId({
        framework: primaryFw,
        projectId: input.projectId,
        suiteName: suitePathName(fileObs, suite.localId),
        file: fileObs.file,
      });
      suiteIdByLocal.set(suite.localId, id);
    }

    // Second pass for parent links and records
    for (const suite of fileObs.suites) {
      const id = suiteIdByLocal.get(suite.localId)!;
      const parentSuiteId = suite.parentLocalId
        ? suiteIdByLocal.get(suite.parentLocalId)
        : undefined;
      const evId = `tev:${sha16(['suite', id, suite.contentHash].join('\0'))}`;
      evidence.push({
        id: evId,
        kind: 'file-span',
        directness: 'direct',
        confidence: 'high',
        freshness: 'current',
        file: fileObs.file,
        symbolName: suite.name,
        span: suite.span,
        contentHash: suite.contentHash,
        sourceFileHash: fileObs.sourceFileHash,
        sourceSnapshotId: input.sourceSnapshotId,
        untrustedSourceData: true,
      });
      evidenceLinks.push({
        id: testEvidenceLinkLogicalId({ evidenceId: evId, role: 'identity' }),
        evidenceId: evId,
        role: 'identity',
      });
      suites.push({
        id,
        revision: 1,
        name: suite.name,
        framework: primaryFw,
        projectId: input.projectId,
        file: fileObs.file,
        symbolName: suite.name,
        parentSuiteId,
        testCaseIds: [],
        analysisLimitations: suite.parameterized?.unresolvedReason
          ? [suite.parameterized.unresolvedReason]
          : undefined,
      });
    }

    for (const tc of fileObs.testCases) {
      const suiteId = tc.suiteLocalId ? suiteIdByLocal.get(tc.suiteLocalId) : undefined;
      const suiteLogicalKey = suiteId;
      const logicalKey = testCaseLogicalKey({
        framework: primaryFw,
        projectId: input.projectId,
        suiteLogicalKey,
        testName: tc.name,
        file: fileObs.file,
        parameterizedShapeFingerprint: tc.parameterized?.parameterShapeFingerprint,
      });
      const id = testCaseLogicalId({
        framework: primaryFw,
        projectId: input.projectId,
        suiteLogicalKey,
        testName: tc.name,
        file: fileObs.file,
        parameterizedShapeFingerprint: tc.parameterized?.parameterShapeFingerprint,
      });
      testIdByLocal.set(tc.localId, id);

      const evId = `tev:${sha16(['test', id, tc.contentHash].join('\0'))}`;
      evidence.push({
        id: evId,
        kind: 'test',
        directness: 'direct',
        confidence: tc.discoveryStatus === 'observed-static' ? 'high' : 'medium',
        freshness: 'current',
        file: fileObs.file,
        symbolName: tc.symbolName,
        span: tc.span,
        contentHash: tc.contentHash,
        sourceFileHash: fileObs.sourceFileHash,
        sourceSnapshotId: input.sourceSnapshotId,
        untrustedSourceData: true,
      });
      evidenceLinks.push({
        id: testEvidenceLinkLogicalId({ evidenceId: evId, role: 'identity' }),
        evidenceId: evId,
        role: 'identity',
      });

      const limitations = [...tc.limitations];
      if (tc.modifiers.skipped) {
        limitations.push('Static skip modifier — not an execution SKIPPED result.');
      }
      if (tc.modifiers.todo) {
        limitations.push('Static todo modifier — not an execution result.');
      }

      testCases.push({
        id,
        revision: 1,
        logicalKey,
        name: tc.name,
        framework: primaryFw,
        projectId: input.projectId,
        suiteId,
        file: fileObs.file,
        symbolName: tc.symbolName,
        span: tc.span,
        contentHash: tc.contentHash,
        sourceSnapshotId: input.sourceSnapshotId,
        parameterized: tc.parameterized
          ? {
              isParameterized: true,
              theoryOrEachLabel: tc.parameterized.label,
              parameterShapeFingerprint: tc.parameterized.parameterShapeFingerprint,
              caseCountKnown: tc.parameterized.staticRowCount,
              unresolvedReason: tc.parameterized.unresolvedReason,
            }
          : undefined,
        staticModifiers: {
          skipped: tc.modifiers.skipped || undefined,
          focused: tc.modifiers.focused || undefined,
          todo: tc.modifiers.todo || undefined,
          concurrent: tc.modifiers.concurrent || undefined,
        },
        discoveryStatus: tc.discoveryStatus,
        assertionIds: [],
        subjectRefIds: [],
        evidenceIds: [evId],
        coverageClaim: 'discovered-only',
        analysisLimitations: limitations.length > 0 ? limitations : undefined,
      });
    }

    for (const a of fileObs.assertions) {
      pushFrontendAssertion(
        a,
        fileObs,
        input,
        testIdByLocal,
        assertions,
        evidence,
        evidenceLinks,
        diagnostics,
      );
    }

    for (const life of fileObs.lifecycle) {
      const suiteId = life.suiteLocalId ? suiteIdByLocal.get(life.suiteLocalId) : undefined;
      const evId = `tev:${sha16(['life', life.localId, life.contentHash].join('\0'))}`;
      evidence.push({
        id: evId,
        kind: 'file-span',
        directness: 'direct',
        confidence: 'medium',
        freshness: 'current',
        file: fileObs.file,
        span: life.span,
        contentHash: life.contentHash,
        sourceFileHash: fileObs.sourceFileHash,
        sourceSnapshotId: input.sourceSnapshotId,
        untrustedSourceData: true,
      });
      lifecycleObservations.push({
        id: `tlife:${sha16(life.localId)}`,
        kind: life.kind,
        suiteId,
        file: fileObs.file,
        span: life.span,
        evidenceIds: [evId],
        limitations: [...life.limitations],
      });
    }

    for (const inv of fileObs.invocations) {
      const testCaseId = inv.testCaseLocalId
        ? (testIdByLocal.get(inv.testCaseLocalId) ?? null)
        : null;
      const evId = `tev:${sha16(['inv', inv.localId, inv.contentHash].join('\0'))}`;
      evidence.push({
        id: evId,
        kind: 'file-span',
        directness: 'indirect',
        confidence: 'medium',
        freshness: 'current',
        file: fileObs.file,
        span: inv.span,
        contentHash: inv.contentHash,
        sourceFileHash: fileObs.sourceFileHash,
        sourceSnapshotId: input.sourceSnapshotId,
        untrustedSourceData: true,
      });
      invocationObservations.push({
        id: `tinv:${sha16(inv.localId)}`,
        testCaseId,
        kind: inv.kind,
        expression: inv.expression,
        file: fileObs.file,
        span: inv.span,
        evidenceIds: [evId],
        limitations: [...inv.limitations],
      });
    }
  }

  // Backend Roslyn tests
  for (const rt of input.roslynTests ?? []) {
    const fw = mapFrameworkId(rt.framework);
    frameworkIds.add(fw);
    const suiteName = rt.className;
    const suiteId = testSuiteLogicalId({
      framework: fw,
      projectId: input.projectId,
      suiteName,
      file: rt.span.file,
    });
    if (!suites.some((s) => s.id === suiteId)) {
      suites.push({
        id: suiteId,
        revision: 1,
        name: suiteName,
        framework: fw,
        projectId: input.projectId,
        file: rt.span.file,
        symbolName: suiteName,
        testCaseIds: [],
      });
    }

    const parameterized =
      rt.isParameterized === true
        ? {
            isParameterized: true as const,
            theoryOrEachLabel: rt.parameterSource ?? 'theory',
            caseCountKnown: rt.inlineDataCount ?? undefined,
            parameterShapeFingerprint: rt.parameterSource
              ? `param:${rt.parameterSource}:${rt.inlineDataCount ?? 'unknown'}`
              : undefined,
            unresolvedReason:
              rt.parameterSource &&
              /MemberData|ClassData|TestCaseSource|DynamicData/i.test(rt.parameterSource)
                ? 'Dynamic parameter source referenced but not executed'
                : undefined,
          }
        : undefined;

    const logicalKey = testCaseLogicalKey({
      framework: fw,
      projectId: input.projectId,
      suiteLogicalKey: suiteId,
      testName: rt.methodName,
      file: rt.span.file,
      parameterizedShapeFingerprint: parameterized?.parameterShapeFingerprint,
    });
    const id = testCaseLogicalId({
      framework: fw,
      projectId: input.projectId,
      suiteLogicalKey: suiteId,
      testName: rt.methodName,
      file: rt.span.file,
      parameterizedShapeFingerprint: parameterized?.parameterShapeFingerprint,
    });

    const graphKey = `${rt.span.file}:${rt.className}.${rt.methodName}`;
    const graphNodeId = input.graphNodeIdsByKey?.get(graphKey);

    const span = {
      startLine: rt.span.line,
      startColumn: rt.span.column,
      endLine: rt.span.endLine ?? rt.span.line,
      endColumn: rt.span.endColumn ?? rt.span.column,
    };
    const contentHash = sha16([rt.className, rt.methodName, rt.span.file, String(rt.span.line)].join('\0'));
    const evId = `tev:${sha16(['csharp-test', id, contentHash].join('\0'))}`;
    evidence.push({
      id: evId,
      kind: 'test',
      directness: 'direct',
      confidence: rt.attributeRecognition === 'inferred' ? 'medium' : 'high',
      freshness: 'current',
      file: rt.span.file,
      symbolName: `${rt.className}.${rt.methodName}`,
      span,
      contentHash,
      sourceSnapshotId: input.sourceSnapshotId,
      graphNodeId,
      untrustedSourceData: true,
      note: rt.provenance,
    });
    evidenceLinks.push({
      id: testEvidenceLinkLogicalId({ evidenceId: evId, role: 'identity' }),
      evidenceId: evId,
      role: 'identity',
    });

    const limitations: string[] = [];
    if (rt.attributeRecognition === 'inferred') {
      limitations.push('Test attribute recognized by syntax fallback (inferred).');
    }
    if (rt.isSkipped) {
      limitations.push('Static skip metadata — not an execution SKIPPED result.');
    }
    if (parameterized?.unresolvedReason) {
      limitations.push(parameterized.unresolvedReason);
    }

    const assertionIds: string[] = [];
    const structured = rt.structuredAssertions ?? [];
    if (structured.length > 0) {
      structured.forEach((sa, ordinal) => {
        const aId = testAssertionLogicalId({
          testCaseId: id,
          category: sa.category,
          target: sa.api,
          expectedFingerprint: sa.expected ?? sa.expectedException ?? sa.text,
          ordinal,
        });
        assertionIds.push(aId);
        const aEv = `tev:${sha16(['csharp-assert', aId, sa.text].join('\0'))}`;
        evidence.push({
          id: aEv,
          kind: 'file-span',
          directness: 'direct',
          confidence: sa.unresolvedReason ? 'low' : 'high',
          freshness: 'current',
          file: rt.span.file,
          symbolName: sa.api,
          span: sa.span
            ? {
                startLine: sa.span.line,
                startColumn: sa.span.column,
                endLine: sa.span.endLine ?? sa.span.line,
                endColumn: sa.span.endColumn ?? sa.span.column,
              }
            : span,
          contentHash: sha16(sa.text),
          sourceSnapshotId: input.sourceSnapshotId,
          untrustedSourceData: true,
          unresolvedReason: sa.unresolvedReason ?? undefined,
        });
        evidenceLinks.push({
          id: testEvidenceLinkLogicalId({ evidenceId: aEv, role: 'assertion' }),
          evidenceId: aEv,
          role: 'assertion',
        });
        assertions.push({
          id: aId,
          testCaseId: id,
          category: mapAssertionCategory(sa.category),
          polarity: mapPolarity(sa.polarity),
          target: sa.api,
          expectedValueOrCondition: sa.expected ?? undefined,
          actualExpression: sa.actual ?? undefined,
          expectedException: sa.expectedException ?? undefined,
          expectedMockInteraction: mapAssertionCategory(sa.category) === 'mock-interaction'
            ? sa.text
            : undefined,
          evidenceIds: [aEv],
          analysisClassification: sa.unresolvedReason
            ? 'unresolved-semantics'
            : 'observed-source',
          unresolvedReason: sa.unresolvedReason ?? undefined,
        });
      });
    } else {
      // Legacy string assertions
      rt.assertions.forEach((text, ordinal) => {
        const aId = testAssertionLogicalId({
          testCaseId: id,
          category: 'other',
          target: 'Assert',
          expectedFingerprint: text,
          ordinal,
        });
        assertionIds.push(aId);
        const aEv = `tev:${sha16(['csharp-assert-legacy', aId, text].join('\0'))}`;
        evidence.push({
          id: aEv,
          kind: 'file-span',
          directness: 'direct',
          confidence: 'medium',
          freshness: 'current',
          file: rt.span.file,
          span,
          contentHash: sha16(text),
          sourceSnapshotId: input.sourceSnapshotId,
          untrustedSourceData: true,
          note: 'Legacy string assertion observation',
        });
        evidenceLinks.push({
          id: testEvidenceLinkLogicalId({ evidenceId: aEv, role: 'assertion' }),
          evidenceId: aEv,
          role: 'assertion',
        });
        assertions.push({
          id: aId,
          testCaseId: id,
          category: 'other',
          polarity: 'unknown',
          actualExpression: text,
          evidenceIds: [aEv],
          analysisClassification: 'partially-resolved',
          analysisLimitations: ['Legacy string-only assertion observation'],
        });
      });
    }

    for (const note of rt.lifecycleNotes ?? []) {
      lifecycleObservations.push({
        id: `tlife:${sha16([id, note].join('\0'))}`,
        kind: note.startsWith('constructor')
          ? 'constructor'
          : note.startsWith('fixture')
            ? 'fixture-interface'
            : note.startsWith('lifecycle')
              ? 'setup'
              : 'other',
        suiteId,
        file: rt.span.file,
        symbolName: note,
        evidenceIds: [evId],
        limitations: ['Lifecycle note from Roslyn — execution not claimed.'],
      });
    }

    for (const mock of rt.mockInteractions ?? []) {
      invocationObservations.push({
        id: `tinv:${sha16([id, mock].join('\0'))}`,
        testCaseId: id,
        kind: 'mock-verify',
        expression: mock,
        file: rt.span.file,
        evidenceIds: [evId],
        limitations: ['Mock interaction observation is not proof of real dependency execution.'],
      });
    }

    // Referenced production symbols → function/service-call observations for traceability.
    for (const ref of rt.referencedSymbols ?? []) {
      const clipped = ref.length > 200 ? ref.slice(0, 200) : ref;
      if (isFrameworkNoiseSymbol(clipped)) continue;
      invocationObservations.push({
        id: `tinv:${sha16([id, 'ref', clipped].join('\0'))}`,
        testCaseId: id,
        kind: looksLikeServiceOrType(clipped) ? 'service-call' : 'function-call',
        expression: clipped,
        file: rt.span.file,
        evidenceIds: [evId],
        limitations: [
          'Referenced-symbol observation from Roslyn; not proof the symbol executed at runtime.',
        ],
      });
    }

    // HTTP route evidence embedded in assertion / mock text (common in WebApplicationFactory tests).
    const httpSourceTexts = [
      ...assertions
        .filter((a) => a.testCaseId === id)
        .flatMap((a) =>
          [a.actualExpression, a.expectedValueOrCondition, a.target].filter(
            (x): x is string => typeof x === 'string' && x.length > 0,
          ),
        ),
      ...(rt.assertions ?? []),
      ...(rt.mockInteractions ?? []),
    ];
    const seenHttp = new Set<string>();
    for (const text of httpSourceTexts) {
      for (const op of extractHttpOperationsFromText(text)) {
        if (seenHttp.has(op.apiOperation)) continue;
        seenHttp.add(op.apiOperation);
        invocationObservations.push({
          id: `tinv:${sha16([id, 'http', op.apiOperation].join('\0'))}`,
          testCaseId: id,
          kind: 'http-request',
          expression: `${op.method} ${op.rawPath}`,
          file: rt.span.file,
          evidenceIds: [evId],
          limitations: [
            'HTTP route extracted from static assertion/expression text — not proof of backend execution.',
            'Interpolated path segments are normalized for catalog matching only.',
          ],
        });
      }
    }

    testCases.push({
      id,
      revision: 1,
      logicalKey,
      name: rt.methodName,
      framework: fw,
      projectId: input.projectId,
      suiteId,
      file: rt.span.file,
      symbolName: `${rt.className}.${rt.methodName}`,
      span,
      contentHash,
      sourceSnapshotId: input.sourceSnapshotId,
      parameterized,
      staticModifiers: rt.isSkipped ? { skipped: true } : undefined,
      discoveryStatus:
        rt.attributeRecognition === 'inferred'
          ? 'partial'
          : parameterized?.unresolvedReason
            ? 'partial'
            : 'observed-static',
      assertionIds,
      subjectRefIds: [],
      evidenceIds: [evId],
      graphNodeId,
      coverageClaim: 'discovered-only',
      analysisLimitations: limitations.length > 0 ? limitations : undefined,
    });
  }

  // Attach assertion ids and suite membership
  const assertionsByTest = new Map<string, string[]>();
  for (const a of assertions) {
    const list = assertionsByTest.get(a.testCaseId) ?? [];
    list.push(a.id);
    assertionsByTest.set(a.testCaseId, list);
  }
  for (let i = 0; i < testCases.length; i += 1) {
    const tc = testCases[i]!;
    const ids = assertionsByTest.get(tc.id) ?? tc.assertionIds;
    testCases[i] = { ...tc, assertionIds: [...ids].sort() };
  }

  const suiteMembers = new Map<string, string[]>();
  for (const tc of testCases) {
    if (!tc.suiteId) continue;
    const list = suiteMembers.get(tc.suiteId) ?? [];
    list.push(tc.id);
    suiteMembers.set(tc.suiteId, list);
  }
  for (let i = 0; i < suites.length; i += 1) {
    const s = suites[i]!;
    suites[i] = {
      ...s,
      testCaseIds: [...(suiteMembers.get(s.id) ?? [])].sort(),
    };
  }

  suites.sort((a, b) => a.id.localeCompare(b.id));
  testCases.sort((a, b) => a.id.localeCompare(b.id));
  assertions.sort((a, b) => a.id.localeCompare(b.id));
  evidence.sort((a, b) => a.id.localeCompare(b.id));
  evidenceLinks.sort((a, b) => a.id.localeCompare(b.id));
  diagnostics.sort((a, b) => a.id.localeCompare(b.id));
  lifecycleObservations.sort((a, b) => a.id.localeCompare(b.id));
  invocationObservations.sort((a, b) => a.id.localeCompare(b.id));

  const frameworks: TestFrameworkReference[] = [...frameworkIds]
    .sort()
    .map((id) => ({
      id,
      displayName: id,
      supportStatus: id === 'playwright' || id === 'unsupported' ? 'unsupported' : 'partial-observation',
    }));

  const unassignedTestCount = testCases.filter((t) => t.subjectRefIds.length === 0).length;

  const snapshot: TestIntelligenceSnapshot = {
    schemaVersion: TEST_INTELLIGENCE_SCHEMA_VERSION,
    identity: {
      projectId: input.projectId,
      sourceSnapshotId: input.sourceSnapshotId,
      sourceSnapshotContentHash: input.sourceSnapshotContentHash,
    },
    compatibility: {
      graphSchemaVersion: COMPATIBLE_GRAPH_SCHEMA_VERSION,
      documentationSchemaVersion: COMPATIBLE_DOCUMENTATION_SCHEMA_VERSION,
      sourceChunkSchemaVersion: COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION,
      analyzerCompatibilityNotes: [
        'F10.2 static discovery from react-analyzer test path + Roslyn tests',
        'Protocol additive fields on Roslyn tests; version remains 1.0.0-roslyn',
      ],
    },
    configuration: {
      includeManuallyConstructed: false,
      frameworks,
      notes: ['Static discovery only — no target test execution'],
    },
    completeness: {
      staticDiscovery: 'partial',
      assertionExtraction: 'partial',
      associations: 'none',
      execution: 'none',
      limitations: [
        'No requirement associations or satisfaction claims',
        'No test execution results',
        'Dynamic parameterized expansion unresolved',
        'Helper-mediated assertion ownership may be unresolved',
        'E2E frameworks unsupported beyond identification',
      ],
    },
    frameworks,
    suites,
    testCases,
    assertions,
    subjects: [],
    evidenceLinks,
    evidence,
    associations: [],
    scenarios: [],
    executionReferences: [],
    diagnostics,
    lifecycleObservations,
    invocationObservations,
    frameworkSupportMatrix: F10_2_FRAMEWORK_SUPPORT_MATRIX,
    coverage: {
      facets: {
        'test-inventory': { present: true, count: testCases.length },
        'assertion-evidence': { present: assertions.length > 0, count: assertions.length },
        'static-associations': { present: false, count: 0 },
        'scenario-association': { present: false, count: 0 },
        'requirement-traceability': { present: false, count: 0 },
        'execution-results': { present: false, count: 0 },
        'instrumented-code-coverage': { present: false },
        'mutation-testing': { present: false },
        'requirement-satisfaction': { present: false, notes: 'Never claimed from static discovery' },
      },
      forbiddenClaims: {
        featureFullyTested: false,
        requirementSatisfied: false,
        businessRuleCompletelyCovered: false,
        associatedTestPasses: false,
        aggregateCoveragePercent: null,
      },
    },
    summary: {
      suiteCount: suites.length,
      testCaseCount: testCases.length,
      assertionCount: assertions.length,
      associationCount: 0,
      unassignedTestCount,
      ambiguousAssociationCount: 0,
      scenarioCount: 0,
      executionReferenceCount: 0,
      manuallyConstructedRecordCount: 0,
      frameworkIds: [...frameworkIds].sort(),
      notes: [
        'F10.2 analyzer-derived inventory',
        'Static modifiers are not execution results',
        'Requirement satisfaction NOT claimed',
      ],
    },
  };

  return snapshot;
}

export function normalizeObservationsToArtifact(
  input: NormalizeDiscoveryInput,
  meta?: { readonly analyzedAt?: string; readonly durationMs?: number },
): TestIntelligenceArtifact {
  return {
    snapshot: normalizeObservationsToSnapshot(input),
    executionMetadata: {
      analyzedAt: meta?.analyzedAt ?? new Date().toISOString(),
      durationMs: meta?.durationMs,
    },
  };
}

function pickPrimaryFrontendFramework(fileObs: FrontendTestFileObservation): TestFrameworkId {
  const confirmed = fileObs.frameworks.find(
    (f) => f.identity === 'confirmed' && (f.id === 'vitest' || f.id === 'jest'),
  );
  if (confirmed) return mapFrameworkId(confirmed.id);
  const any = fileObs.frameworks[0];
  return any ? mapFrameworkId(any.id) : 'unknown';
}

function suitePathName(fileObs: FrontendTestFileObservation, localId: string): string {
  const parts: string[] = [];
  let current = fileObs.suites.find((s) => s.localId === localId);
  const guard = new Set<string>();
  while (current && !guard.has(current.localId)) {
    guard.add(current.localId);
    parts.unshift(current.name);
    current = current.parentLocalId
      ? fileObs.suites.find((s) => s.localId === current!.parentLocalId)
      : undefined;
  }
  return parts.join(' > ') || localId;
}

function pushFrontendAssertion(
  a: FrontendAssertionObservation,
  fileObs: FrontendTestFileObservation,
  input: NormalizeDiscoveryInput,
  testIdByLocal: Map<string, string>,
  assertions: TestAssertionRecord[],
  evidence: EvidenceReference[],
  evidenceLinks: TestEvidenceReference[],
  diagnostics: TestAnalysisDiagnostic[],
): void {
  const testCaseId = a.testCaseLocalId
    ? testIdByLocal.get(a.testCaseLocalId)
    : undefined;
  if (!testCaseId) {
    diagnostics.push({
      id: `tdiag:${sha16(['unowned-assert', a.localId].join('\0'))}`,
      severity: 'info',
      code: 'ASSERTION_OWNERSHIP_UNRESOLVED',
      message: `Assertion ${a.matcher} ownership unresolved in ${fileObs.file}`,
    });
    // Still record with a synthetic unresolved owner only when we have no test —
    // skip orphan assertions without inventing a test case.
    if (a.ownership === 'helper-unresolved') {
      // Keep diagnostic only; do not fabricate testCaseId
    }
    return;
  }

  const ordinal = assertions.filter((x) => x.testCaseId === testCaseId).length;
  const id = testAssertionLogicalId({
    testCaseId,
    category: a.category,
    target: a.matcher,
    expectedFingerprint: a.expectedExpression ?? a.actualExpression ?? a.matcher,
    ordinal,
  });
  const evId = `tev:${sha16(['fe-assert', id, a.contentHash].join('\0'))}`;
  evidence.push({
    id: evId,
    kind: 'file-span',
    directness: a.ownership === 'direct' ? 'direct' : 'unresolved',
    confidence: a.analysisClassification === 'observed-source' ? 'high' : 'low',
    freshness: 'current',
    file: fileObs.file,
    symbolName: a.matcher,
    span: a.span,
    contentHash: a.contentHash,
    sourceFileHash: fileObs.sourceFileHash,
    sourceSnapshotId: input.sourceSnapshotId,
    untrustedSourceData: true,
    redactedExcerpt: a.evidenceText,
    unresolvedReason: a.unresolvedReason,
  });
  evidenceLinks.push({
    id: testEvidenceLinkLogicalId({ evidenceId: evId, role: 'assertion' }),
    evidenceId: evId,
    role: 'assertion',
  });
  assertions.push({
    id,
    testCaseId,
    category: mapAssertionCategory(a.category),
    polarity: a.polarity,
    target: a.matcher,
    expectedValueOrCondition: a.expectedExpression,
    actualExpression: a.actualExpression,
    expectedMockInteraction:
      a.category === 'mock-interaction' ? a.evidenceText : undefined,
    expectedUiBehavior: a.category === 'ui-behavior' ? a.matcher : undefined,
    evidenceIds: [evId],
    analysisClassification: a.analysisClassification,
    unresolvedReason: a.unresolvedReason,
    analysisLimitations:
      a.limitations.length > 0
        ? [...a.limitations, ...(a.asyncModifier ? [`async-modifier:${a.asyncModifier}`] : [])]
        : a.asyncModifier
          ? [`async-modifier:${a.asyncModifier}`]
          : undefined,
  });
}

function isFrameworkNoiseSymbol(symbol: string): boolean {
  const s = symbol.trim();
  if (!s) return true;
  return (
    /^(System\.|Xunit\.|NUnit\.|Microsoft\.|Moq\.|NSubstitute\.|FluentAssertions\.)/.test(s) ||
    /^(Assert|Fact|Theory|InlineData|HttpStatusCode|HttpClient|WebApplicationFactory|ITestOutputHelper)\b/.test(
      s,
    ) ||
    s === 'string' ||
    s === 'int' ||
    s === 'bool' ||
    s === 'Task' ||
    s === 'CancellationToken'
  );
}

function looksLikeServiceOrType(symbol: string): boolean {
  // Types / namespaces without call parentheses — treat as service-call for catalog resolution.
  return !symbol.includes('(') && (/^[A-Z]/.test(symbol) || symbol.includes('.'));
}
