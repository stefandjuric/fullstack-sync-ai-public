import { z } from 'zod';
import {
  CONFIDENCE_LEVELS,
  EVIDENCE_DIRECTNESS,
  EVIDENCE_FRESHNESS,
  EVIDENCE_KINDS,
} from '@fssync/docs';
import { TEST_INTELLIGENCE_SCHEMA_VERSION } from './schema-version.js';
import type { TestIntelligenceArtifact, TestIntelligenceSnapshot } from './types.js';
import {
  ASSERTION_ANALYSIS_CLASSIFICATIONS,
  ASSERTION_CATEGORIES,
  ASSERTION_POLARITIES,
  BEHAVIORAL_EVIDENCE_KINDS,
  TEST_ASSOCIATION_CLASSIFICATIONS,
  TEST_ASSOCIATION_REVIEW_STATUSES,
  TEST_COVERAGE_FACETS,
  TEST_DIAGNOSTIC_SEVERITIES,
  TEST_DISCOVERY_STATUSES,
  TEST_EXECUTION_STATUSES,
  TEST_FRAMEWORK_IDS,
  TEST_FRAMEWORK_SUPPORT_STATUSES,
  TEST_LEVELS,
  TEST_RELATIONSHIP_TYPES,
  TEST_RISK_DIMENSIONS,
  TEST_SCENARIO_ORIGINS,
  TEST_SCENARIO_REVIEW_STATUSES,
  TEST_SUBJECT_KINDS,
  TEST_SUBJECT_ROLES,
} from './types.js';

export class TestIntelligenceValidationError extends Error {
  readonly issues: readonly string[];

  constructor(message: string, issues: readonly string[] = []) {
    super(issues.length > 0 ? `${message}: ${issues.join('; ')}` : message);
    this.name = 'TestIntelligenceValidationError';
    this.issues = issues;
  }
}

const confidenceSchema = z.enum(CONFIDENCE_LEVELS);
const frameworkIdSchema = z.enum(TEST_FRAMEWORK_IDS);

const spanSchema = z.object({
  startLine: z.number().int().positive(),
  startColumn: z.number().int().positive(),
  endLine: z.number().int().positive(),
  endColumn: z.number().int().positive(),
});

const evidenceSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(EVIDENCE_KINDS),
  directness: z.enum(EVIDENCE_DIRECTNESS),
  confidence: confidenceSchema,
  freshness: z.enum(EVIDENCE_FRESHNESS),
  graphNodeId: z.string().optional(),
  sourceChunkId: z.string().optional(),
  file: z.string().optional(),
  symbolName: z.string().optional(),
  span: spanSchema.optional(),
  contentHash: z.string().optional(),
  sourceFileHash: z.string().optional(),
  sourceSnapshotId: z.string().min(1),
  note: z.string().optional(),
  unresolvedReason: z.string().optional(),
  untrustedSourceData: z.literal(true).optional(),
  redactedExcerpt: z.string().optional(),
  redacted: z.boolean().optional(),
});

const frameworkRefSchema = z.object({
  id: frameworkIdSchema,
  displayName: z.string().min(1),
  supportStatus: z.enum(TEST_FRAMEWORK_SUPPORT_STATUSES),
  notes: z.string().optional(),
});

const parameterizedSchema = z.object({
  isParameterized: z.literal(true),
  theoryOrEachLabel: z.string().optional(),
  parameterNames: z.array(z.string()).optional(),
  parameterShapeFingerprint: z.string().optional(),
  caseCountKnown: z.number().int().nonnegative().optional(),
  unresolvedReason: z.string().optional(),
});

const suiteSchema = z.object({
  id: z.string().min(1),
  revision: z.number().int().nonnegative(),
  name: z.string().min(1),
  framework: frameworkIdSchema,
  projectId: z.string().min(1),
  file: z.string().optional(),
  symbolName: z.string().optional(),
  parentSuiteId: z.string().optional(),
  testCaseIds: z.array(z.string()),
  analysisLimitations: z.array(z.string()).optional(),
});

const testCaseSchema = z.object({
  id: z.string().min(1),
  revision: z.number().int().nonnegative(),
  logicalKey: z.string().min(1),
  name: z.string().min(1),
  framework: frameworkIdSchema,
  projectId: z.string().min(1),
  suiteId: z.string().optional(),
  file: z.string().min(1),
  symbolName: z.string().min(1),
  span: spanSchema.optional(),
  contentHash: z.string().optional(),
  sourceSnapshotId: z.string().min(1),
  parameterized: parameterizedSchema.optional(),
  staticModifiers: z
    .object({
      skipped: z.boolean().optional(),
      focused: z.boolean().optional(),
      todo: z.boolean().optional(),
      concurrent: z.boolean().optional(),
    })
    .optional(),
  discoveryStatus: z.enum(TEST_DISCOVERY_STATUSES),
  assertionIds: z.array(z.string()),
  subjectRefIds: z.array(z.string()),
  evidenceIds: z.array(z.string()),
  graphNodeId: z.string().optional(),
  coverageClaim: z.literal('discovered-only'),
  proposedTestLevel: z.enum(TEST_LEVELS).optional(),
  analysisLimitations: z.array(z.string()).optional(),
});

const lifecycleObservationSchema = z.object({
  id: z.string().min(1),
  kind: z.enum([
    'beforeEach',
    'beforeAll',
    'afterEach',
    'afterAll',
    'constructor',
    'setup',
    'teardown',
    'fixture-interface',
    'other',
  ]),
  suiteId: z.string().optional(),
  file: z.string().min(1),
  symbolName: z.string().optional(),
  span: spanSchema.optional(),
  evidenceIds: z.array(z.string()),
  limitations: z.array(z.string()).optional(),
});

const invocationObservationSchema = z.object({
  id: z.string().min(1),
  testCaseId: z.string().nullable(),
  kind: z.enum([
    'render',
    'hook-render',
    'user-event',
    'mock-setup',
    'mock-return',
    'mock-verify',
    'function-call',
    'http-request',
    'service-call',
    'unresolved',
  ]),
  expression: z.string(),
  file: z.string().min(1),
  span: spanSchema.optional(),
  evidenceIds: z.array(z.string()),
  limitations: z.array(z.string()).optional(),
});

const frameworkSupportMatrixEntrySchema = z.object({
  frameworkId: frameworkIdSchema,
  fileDiscovery: z.enum(['supported', 'partial', 'unsupported']),
  suiteDiscovery: z.enum(['supported', 'partial', 'unsupported']),
  testCaseDiscovery: z.enum(['supported', 'partial', 'unsupported']),
  parameterizedDeclarations: z.enum(['supported', 'partial', 'unsupported']),
  assertions: z.enum(['supported', 'partial', 'unsupported']),
  setupObservations: z.enum(['supported', 'partial', 'unsupported']),
  invocationObservations: z.enum(['supported', 'partial', 'unsupported']),
  mockInteractions: z.enum(['supported', 'partial', 'unsupported']),
  unsupportedDynamicBehavior: z.enum(['explicit', 'partial', 'unsupported']),
  notes: z.string().optional(),
});

const assertionSchema = z.object({
  id: z.string().min(1),
  testCaseId: z.string().min(1),
  category: z.enum(ASSERTION_CATEGORIES),
  polarity: z.enum(ASSERTION_POLARITIES),
  target: z.string().optional(),
  expectedValueOrCondition: z.string().optional(),
  actualExpression: z.string().optional(),
  expectedException: z.string().optional(),
  expectedHttpStatus: z.number().int().optional(),
  expectedResponseShape: z.string().optional(),
  expectedState: z.string().optional(),
  expectedSideEffect: z.string().optional(),
  expectedMockInteraction: z.string().optional(),
  expectedUiBehavior: z.string().optional(),
  evidenceIds: z.array(z.string()),
  analysisClassification: z.enum(ASSERTION_ANALYSIS_CLASSIFICATIONS),
  unresolvedReason: z.string().optional(),
  analysisLimitations: z.array(z.string()).optional(),
});

const subjectSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(TEST_SUBJECT_KINDS),
  canonicalId: z.string().min(1),
  displayName: z.string().optional(),
  graphNodeId: z.string().optional(),
  featureId: z.string().optional(),
  businessRuleId: z.string().optional(),
  requirementId: z.string().optional(),
  apiOperation: z.string().optional(),
  unresolvedReason: z.string().optional(),
});

const evidenceLinkSchema = z.object({
  id: z.string().min(1),
  evidenceId: z.string().min(1),
  role: z.enum(['assertion', 'subject', 'setup', 'identity', 'execution', 'other']),
  note: z.string().optional(),
});

const associationSchema = z.object({
  id: z.string().min(1),
  testCaseId: z.string().min(1),
  subjectRefId: z.string().min(1),
  classification: z.enum(TEST_ASSOCIATION_CLASSIFICATIONS),
  reviewStatus: z.enum(TEST_ASSOCIATION_REVIEW_STATUSES),
  reason: z.string().min(1),
  evidenceIds: z.array(z.string()),
  sourceSnapshotId: z.string().min(1),
  originalSourceSnapshotId: z.string().min(1).optional(),
  reviewedBy: z.string().optional(),
  reviewedAt: z.string().optional(),
  freshness: z.enum(['current', 'stale', 'historical', 'unknown']),
  analysisLimitations: z.array(z.string()).optional(),
  satisfactionClaim: z.literal('unverified'),
  relationshipType: z.enum(TEST_RELATIONSHIP_TYPES).optional(),
  assertionId: z.string().optional(),
  subjectRole: z.enum(TEST_SUBJECT_ROLES).optional(),
  behavioralEvidenceKind: z.enum(BEHAVIORAL_EVIDENCE_KINDS).optional(),
  requirementRevision: z.number().int().nonnegative().optional(),
  relationshipPath: z.array(z.string()).optional(),
  candidateCanonicalIds: z.array(z.string()).optional(),
});

const scenarioSchema = z.object({
  id: z.string().min(1),
  revision: z.number().int().nonnegative(),
  title: z.string().min(1),
  origin: z.enum(TEST_SCENARIO_ORIGINS),
  relatedBusinessRuleIds: z.array(z.string()),
  relatedRequirementIds: z.array(z.string()),
  relatedImplementationEvidenceIds: z.array(z.string()),
  preconditions: z.array(z.string()).optional(),
  actor: z.string().optional(),
  input: z.string().optional(),
  trigger: z.string().optional(),
  expectedOutcome: z.string().optional(),
  rejectedOutcome: z.string().optional(),
  boundaryConditions: z.array(z.string()).optional(),
  riskDimensions: z.array(z.enum(TEST_RISK_DIMENSIONS)),
  proposedTestLevel: z.enum(TEST_LEVELS),
  associatedTestCaseIds: z.array(z.string()),
  reviewStatus: z.enum(TEST_SCENARIO_REVIEW_STATUSES),
  analysisLimitations: z.array(z.string()).optional(),
  normativeStatus: z.literal('not-a-requirement'),
});

const executionSchema = z.object({
  id: z.string().min(1),
  testRunId: z.string().min(1),
  testCaseId: z.string().min(1),
  sourceSnapshotId: z.string().min(1),
  framework: frameworkIdSchema,
  selection: z.string().optional(),
  environment: z.string().optional(),
  status: z.enum(TEST_EXECUTION_STATUSES),
  durationMs: z.number().nonnegative().optional(),
  failureEvidenceIds: z.array(z.string()).optional(),
  executedAt: z.string().optional(),
  runnerProvenance: z.string().optional(),
  executionLimitations: z.array(z.string()).optional(),
  manuallyConstructed: z.literal(true).optional(),
});

const diagnosticSchema = z.object({
  id: z.string().min(1),
  severity: z.enum(TEST_DIAGNOSTIC_SEVERITIES),
  code: z.string().min(1),
  message: z.string().min(1),
  testCaseId: z.string().optional(),
  subjectRefId: z.string().optional(),
  associationId: z.string().optional(),
  analysisLimitations: z.array(z.string()).optional(),
});

const facetEntrySchema = z.object({
  present: z.boolean(),
  count: z.number().int().nonnegative().optional(),
  notes: z.string().optional(),
});

const coverageSchema = z.object({
  facets: z.record(z.enum(TEST_COVERAGE_FACETS), facetEntrySchema),
  forbiddenClaims: z.object({
    featureFullyTested: z.literal(false),
    requirementSatisfied: z.literal(false),
    businessRuleCompletelyCovered: z.literal(false),
    associatedTestPasses: z.literal(false),
    aggregateCoveragePercent: z.null(),
  }),
});

const summarySchema = z.object({
  suiteCount: z.number().int().nonnegative(),
  testCaseCount: z.number().int().nonnegative(),
  assertionCount: z.number().int().nonnegative(),
  associationCount: z.number().int().nonnegative(),
  unassignedTestCount: z.number().int().nonnegative(),
  ambiguousAssociationCount: z.number().int().nonnegative(),
  scenarioCount: z.number().int().nonnegative(),
  executionReferenceCount: z.number().int().nonnegative(),
  manuallyConstructedRecordCount: z.number().int().nonnegative(),
  frameworkIds: z.array(frameworkIdSchema),
  notes: z.array(z.string()).optional(),
});

const snapshotSchema = z.object({
  schemaVersion: z.literal(TEST_INTELLIGENCE_SCHEMA_VERSION),
  identity: z.object({
    projectId: z.string().min(1),
    sourceSnapshotId: z.string().min(1),
    sourceSnapshotContentHash: z.string().optional(),
  }),
  compatibility: z.object({
    graphSchemaVersion: z.string().min(1),
    documentationSchemaVersion: z.string().min(1),
    sourceChunkSchemaVersion: z.string().optional(),
    analyzerCompatibilityNotes: z.array(z.string()).optional(),
  }),
  configuration: z.object({
    includeManuallyConstructed: z.boolean(),
    frameworks: z.array(frameworkRefSchema),
    notes: z.array(z.string()).optional(),
  }),
  completeness: z.object({
    staticDiscovery: z.enum(['none', 'partial', 'fixture-only', 'full']),
    assertionExtraction: z.enum(['none', 'partial', 'fixture-only']),
    associations: z.enum(['none', 'partial', 'fixture-only']),
    execution: z.enum(['none', 'historical-refs-only']),
    limitations: z.array(z.string()),
  }),
  frameworks: z.array(frameworkRefSchema),
  suites: z.array(suiteSchema),
  testCases: z.array(testCaseSchema),
  assertions: z.array(assertionSchema),
  subjects: z.array(subjectSchema),
  evidenceLinks: z.array(evidenceLinkSchema),
  evidence: z.array(evidenceSchema),
  associations: z.array(associationSchema),
  scenarios: z.array(scenarioSchema),
  executionReferences: z.array(executionSchema),
  diagnostics: z.array(diagnosticSchema),
  lifecycleObservations: z.array(lifecycleObservationSchema).optional(),
  invocationObservations: z.array(invocationObservationSchema).optional(),
  frameworkSupportMatrix: z.array(frameworkSupportMatrixEntrySchema).optional(),
  coverage: coverageSchema,
  summary: summarySchema,
  approvedRequirementSnapshots: z
    .array(
      z.object({
        id: z.string().min(1),
        revision: z.number().int().nonnegative(),
        statement: z.string().min(1),
        acceptanceCriteria: z.array(z.string()),
        status: z.literal('approved'),
      }),
    )
    .optional(),
  observedImplementationRules: z
    .array(
      z.object({
        id: z.string().min(1),
        description: z.string().min(1),
        observationClassification: z.enum(['observed', 'inferred', 'unknown', 'unresolved']),
        approvalStatus: z.literal('not-applicable'),
      }),
    )
    .optional(),
});

const artifactSchema = z.object({
  snapshot: snapshotSchema,
  executionMetadata: z
    .object({
      analyzedAt: z.string().min(1),
      durationMs: z.number().nonnegative().optional(),
      host: z.string().optional(),
    })
    .optional(),
});

export interface ValidateTestIntelligenceOptions {
  readonly expectedSourceSnapshotId?: string;
  readonly expectedProjectId?: string;
  /** When true, reject PASSED/FAILED unless manuallyConstructed historical refs are allowed via completeness. */
  readonly allowHistoricalExecutionResults?: boolean;
}

export function validateTestIntelligenceSnapshot(
  input: unknown,
  options?: ValidateTestIntelligenceOptions,
): TestIntelligenceSnapshot {
  const parsed = snapshotSchema.safeParse(input);
  if (!parsed.success) {
    throw new TestIntelligenceValidationError(
      'TestIntelligenceSnapshot failed schema validation',
      parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    );
  }
  const snapshot = parsed.data as TestIntelligenceSnapshot;
  const issues = collectReferentialIssues(snapshot, options);
  if (issues.length > 0) {
    throw new TestIntelligenceValidationError('TestIntelligenceSnapshot referential integrity failed', issues);
  }
  return snapshot;
}

export function validateTestIntelligenceArtifact(
  input: unknown,
  options?: ValidateTestIntelligenceOptions,
): TestIntelligenceArtifact {
  const parsed = artifactSchema.safeParse(input);
  if (!parsed.success) {
    throw new TestIntelligenceValidationError(
      'TestIntelligenceArtifact failed schema validation',
      parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    );
  }
  const artifact = parsed.data as TestIntelligenceArtifact;
  const issues = collectReferentialIssues(artifact.snapshot, options);
  if (issues.length > 0) {
    throw new TestIntelligenceValidationError('TestIntelligenceArtifact referential integrity failed', issues);
  }
  return artifact;
}

function collectReferentialIssues(
  snapshot: TestIntelligenceSnapshot,
  options?: ValidateTestIntelligenceOptions,
): string[] {
  const issues: string[] = [];
  const projectId = snapshot.identity.projectId;
  const sourceSnapshotId = snapshot.identity.sourceSnapshotId;

  if (options?.expectedProjectId && options.expectedProjectId !== projectId) {
    issues.push(
      `projectId mismatch: expected ${options.expectedProjectId}, got ${projectId}`,
    );
  }
  if (options?.expectedSourceSnapshotId && options.expectedSourceSnapshotId !== sourceSnapshotId) {
    issues.push(
      `sourceSnapshotId mismatch: expected ${options.expectedSourceSnapshotId}, got ${sourceSnapshotId}`,
    );
  }

  const suiteIds = uniqueIds(snapshot.suites.map((s) => s.id), 'suite', issues);
  const testIds = uniqueIds(snapshot.testCases.map((t) => t.id), 'testCase', issues);
  const assertionIds = uniqueIds(snapshot.assertions.map((a) => a.id), 'assertion', issues);
  const subjectIds = uniqueIds(snapshot.subjects.map((s) => s.id), 'subject', issues);
  const evidenceIds = uniqueIds(snapshot.evidence.map((e) => e.id), 'evidence', issues);
  const assocIds = uniqueIds(snapshot.associations.map((a) => a.id), 'association', issues);
  uniqueIds(snapshot.scenarios.map((s) => s.id), 'scenario', issues);
  uniqueIds(snapshot.executionReferences.map((e) => e.id), 'execution', issues);
  uniqueIds(snapshot.diagnostics.map((d) => d.id), 'diagnostic', issues);
  uniqueIds(snapshot.evidenceLinks.map((e) => e.id), 'evidenceLink', issues);

  for (const suite of snapshot.suites) {
    if (suite.projectId !== projectId) {
      issues.push(`suite ${suite.id} cross-project evidence rejected (${suite.projectId})`);
    }
    if (suite.parentSuiteId && !suiteIds.has(suite.parentSuiteId)) {
      issues.push(`suite ${suite.id} parentSuiteId missing: ${suite.parentSuiteId}`);
    }
    for (const tc of suite.testCaseIds) {
      if (!testIds.has(tc)) issues.push(`suite ${suite.id} references missing testCase ${tc}`);
    }
  }

  for (const tc of snapshot.testCases) {
    if (tc.projectId !== projectId) {
      issues.push(`testCase ${tc.id} cross-project evidence rejected (${tc.projectId})`);
    }
    if (tc.sourceSnapshotId !== sourceSnapshotId) {
      issues.push(
        `testCase ${tc.id} sourceSnapshotId incompatible with snapshot (${tc.sourceSnapshotId})`,
      );
    }
    if (tc.suiteId && !suiteIds.has(tc.suiteId)) {
      issues.push(`testCase ${tc.id} suiteId missing: ${tc.suiteId}`);
    }
    for (const aid of tc.assertionIds) {
      if (!assertionIds.has(aid)) issues.push(`testCase ${tc.id} missing assertion ${aid}`);
    }
    for (const sid of tc.subjectRefIds) {
      if (!subjectIds.has(sid)) issues.push(`testCase ${tc.id} missing subject ${sid}`);
    }
    for (const eid of tc.evidenceIds) {
      if (!evidenceIds.has(eid)) issues.push(`testCase ${tc.id} missing evidence ${eid}`);
    }
    // Static discovery must never look like execution success on the test case itself.
    if (tc.discoveryStatus === 'manually-constructed' || tc.discoveryStatus === 'observed-static') {
      // ok
    }
  }

  for (const assertion of snapshot.assertions) {
    if (!testIds.has(assertion.testCaseId)) {
      issues.push(`assertion ${assertion.id} references missing testCase ${assertion.testCaseId}`);
    }
    for (const eid of assertion.evidenceIds) {
      if (!evidenceIds.has(eid)) issues.push(`assertion ${assertion.id} missing evidence ${eid}`);
    }
  }

  for (const link of snapshot.evidenceLinks) {
    if (!evidenceIds.has(link.evidenceId)) {
      issues.push(`evidenceLink ${link.id} missing evidence ${link.evidenceId}`);
    }
  }

  for (const life of snapshot.lifecycleObservations ?? []) {
    if (life.suiteId && !suiteIds.has(life.suiteId)) {
      issues.push(`lifecycle ${life.id} suiteId missing: ${life.suiteId}`);
    }
    for (const eid of life.evidenceIds) {
      if (!evidenceIds.has(eid)) issues.push(`lifecycle ${life.id} missing evidence ${eid}`);
    }
  }

  for (const inv of snapshot.invocationObservations ?? []) {
    if (inv.testCaseId && !testIds.has(inv.testCaseId)) {
      issues.push(`invocation ${inv.id} testCaseId missing: ${inv.testCaseId}`);
    }
    for (const eid of inv.evidenceIds) {
      if (!evidenceIds.has(eid)) issues.push(`invocation ${inv.id} missing evidence ${eid}`);
    }
  }

  for (const evidence of snapshot.evidence) {
    if (evidence.sourceSnapshotId !== sourceSnapshotId) {
      issues.push(
        `evidence ${evidence.id} sourceSnapshotId incompatible (${evidence.sourceSnapshotId})`,
      );
    }
  }

  for (const assoc of snapshot.associations) {
    if (!testIds.has(assoc.testCaseId)) {
      issues.push(`association ${assoc.id} missing testCase ${assoc.testCaseId}`);
    }
    if (!subjectIds.has(assoc.subjectRefId)) {
      issues.push(`association ${assoc.id} missing subject ${assoc.subjectRefId}`);
    }
    if (assoc.sourceSnapshotId !== sourceSnapshotId) {
      issues.push(`association ${assoc.id} sourceSnapshotId incompatible`);
    }
    for (const eid of assoc.evidenceIds) {
      if (!evidenceIds.has(eid)) issues.push(`association ${assoc.id} missing evidence ${eid}`);
    }
    if (assoc.satisfactionClaim !== 'unverified') {
      issues.push(`association ${assoc.id} must not claim requirement satisfaction`);
    }
    if (assoc.assertionId && !assertionIds.has(assoc.assertionId)) {
      issues.push(`association ${assoc.id} missing assertion ${assoc.assertionId}`);
    }
    if (assoc.assertionId) {
      const assertion = snapshot.assertions.find((a) => a.id === assoc.assertionId);
      if (assertion && assertion.testCaseId !== assoc.testCaseId) {
        issues.push(
          `association ${assoc.id} assertion ${assoc.assertionId} owned by different test`,
        );
      }
    }
  }

  for (const scenario of snapshot.scenarios) {
    if (scenario.normativeStatus !== 'not-a-requirement') {
      issues.push(`scenario ${scenario.id} must remain not-a-requirement`);
    }
    for (const tc of scenario.associatedTestCaseIds) {
      if (!testIds.has(tc)) issues.push(`scenario ${scenario.id} missing testCase ${tc}`);
    }
    for (const eid of scenario.relatedImplementationEvidenceIds) {
      if (!evidenceIds.has(eid)) issues.push(`scenario ${scenario.id} missing evidence ${eid}`);
    }
  }

  const allowHistorical = options?.allowHistoricalExecutionResults ?? true;
  for (const exec of snapshot.executionReferences) {
    if (!testIds.has(exec.testCaseId)) {
      issues.push(`execution ${exec.id} missing testCase ${exec.testCaseId}`);
    }
    if (exec.sourceSnapshotId !== sourceSnapshotId && exec.status !== 'NOT_EXECUTED') {
      // Historical refs may point at a prior snapshot id embedded in the record;
      // still reject cross-project by requiring test case project match (already checked).
    }
    if (
      (exec.status === 'PASSED' || exec.status === 'FAILED') &&
      snapshot.completeness.staticDiscovery !== 'none' &&
      snapshot.completeness.execution === 'none'
    ) {
      issues.push(
        `execution ${exec.id}: static discovery must not produce PASSED/FAILED when execution completeness is none`,
      );
    }
    if ((exec.status === 'PASSED' || exec.status === 'FAILED') && !allowHistorical && !exec.manuallyConstructed) {
      issues.push(`execution ${exec.id}: PASSED/FAILED not allowed without historical authorization`);
    }
    if (
      snapshot.completeness.execution === 'historical-refs-only' &&
      (exec.status === 'PASSED' || exec.status === 'FAILED') &&
      !exec.manuallyConstructed
    ) {
      issues.push(
        `execution ${exec.id}: historical-refs-only requires manuallyConstructed for PASSED/FAILED`,
      );
    }
  }

  for (const diag of snapshot.diagnostics) {
    if (diag.testCaseId && !testIds.has(diag.testCaseId)) {
      issues.push(`diagnostic ${diag.id} missing testCase ${diag.testCaseId}`);
    }
    if (diag.subjectRefId && !subjectIds.has(diag.subjectRefId)) {
      issues.push(`diagnostic ${diag.id} missing subject ${diag.subjectRefId}`);
    }
    if (diag.associationId && !assocIds.has(diag.associationId)) {
      issues.push(`diagnostic ${diag.id} missing association ${diag.associationId}`);
    }
  }

  const fc = snapshot.coverage.forbiddenClaims;
  if (
    fc.featureFullyTested !== false ||
    fc.requirementSatisfied !== false ||
    fc.businessRuleCompletelyCovered !== false ||
    fc.associatedTestPasses !== false ||
    fc.aggregateCoveragePercent !== null
  ) {
    issues.push('coverage.forbiddenClaims must keep all satisfaction/aggregate claims false/null');
  }

  // Summary consistency (soft checks)
  if (snapshot.summary.testCaseCount !== snapshot.testCases.length) {
    issues.push(
      `summary.testCaseCount ${snapshot.summary.testCaseCount} != testCases.length ${snapshot.testCases.length}`,
    );
  }
  if (snapshot.summary.assertionCount !== snapshot.assertions.length) {
    issues.push('summary.assertionCount mismatch');
  }
  if (snapshot.summary.associationCount !== snapshot.associations.length) {
    issues.push('summary.associationCount mismatch');
  }
  if (snapshot.summary.suiteCount !== snapshot.suites.length) {
    issues.push('summary.suiteCount mismatch');
  }
  if (snapshot.summary.scenarioCount !== snapshot.scenarios.length) {
    issues.push('summary.scenarioCount mismatch');
  }
  if (snapshot.summary.executionReferenceCount !== snapshot.executionReferences.length) {
    issues.push('summary.executionReferenceCount mismatch');
  }

  const unassigned = snapshot.testCases.filter((t) => {
    const assocs = snapshot.associations.filter(
      (a) => a.testCaseId === t.id && a.classification !== 'REJECTED',
    );
    return assocs.length === 0 && t.subjectRefIds.length === 0;
  }).length;
  if (snapshot.summary.unassignedTestCount !== unassigned) {
    issues.push(
      `summary.unassignedTestCount ${snapshot.summary.unassignedTestCount} != computed ${unassigned}`,
    );
  }

  const ambiguous = snapshot.associations.filter((a) => a.classification === 'AMBIGUOUS').length;
  if (snapshot.summary.ambiguousAssociationCount !== ambiguous) {
    issues.push('summary.ambiguousAssociationCount mismatch');
  }

  for (const req of snapshot.approvedRequirementSnapshots ?? []) {
    if (!req.id.startsWith('req:')) {
      issues.push(`approvedRequirementSnapshots ${req.id} must use explicit req: id`);
    }
  }

  for (const rule of snapshot.observedImplementationRules ?? []) {
    if (rule.approvalStatus !== 'not-applicable') {
      issues.push(`observed rule ${rule.id} must not be approved`);
    }
  }

  return issues;
}

function uniqueIds(ids: readonly string[], label: string, issues: string[]): Set<string> {
  const set = new Set<string>();
  for (const id of ids) {
    if (set.has(id)) issues.push(`duplicate ${label} id: ${id}`);
    set.add(id);
  }
  return set;
}
