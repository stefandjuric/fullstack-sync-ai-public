import { z } from 'zod';
import { DOCUMENTATION_SCHEMA_VERSION } from './schema-version.js';
import type { DocumentationArtifact, DocumentationSnapshot } from './types.js';
import {
  BUSINESS_RULE_CATEGORIES,
  CONFIDENCE_LEVELS,
  EVIDENCE_DIRECTNESS,
  EVIDENCE_FRESHNESS,
  EVIDENCE_KINDS,
  FEATURE_CANDIDATE_STATUSES,
  FEATURE_KINDS,
  OBSERVATION_CLASSIFICATIONS,
  OBSERVATION_RELEVANCE_KINDS,
  RELATIONSHIP_KINDS,
  RELATIONSHIP_ORIGINS,
  REQUIREMENT_STATUSES,
} from './types.js';

const confidenceSchema = z.enum(CONFIDENCE_LEVELS);
const observationSchema = z.enum(OBSERVATION_CLASSIFICATIONS);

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

const testSchema = z.object({
  id: z.string().min(1),
  framework: z.string().min(1),
  file: z.string().min(1),
  symbolName: z.string().min(1),
  featureIds: z.array(z.string()),
  ruleIds: z.array(z.string()),
  requirementIds: z.array(z.string()),
  evidenceIds: z.array(z.string()),
  confidence: confidenceSchema,
  assertionNotes: z.array(z.string()).optional(),
  coverageClaim: z.literal('discovered-only'),
});

const structuredConditionSchema = z.object({
  kind: z.enum(['equals', 'not-equals', 'truthy', 'falsy', 'custom']),
  subject: z.string().optional(),
  value: z.string().optional(),
  raw: z.string().optional(),
});

const opaqueConditionSchema = z.object({
  kind: z.literal('opaque'),
  evidenceIds: z.array(z.string()).min(1),
});

const businessRuleSchema = z.object({
  id: z.string().min(1),
  revision: z.number().int().nonnegative(),
  category: z.enum(BUSINESS_RULE_CATEGORIES),
  description: z.string().min(1),
  trigger: z.string().optional(),
  preconditions: z.array(z.string()).optional(),
  condition: z.union([structuredConditionSchema, opaqueConditionSchema]).optional(),
  observedOutcome: z.string().optional(),
  rejectionOutcome: z.string().optional(),
  actor: z.string().optional(),
  featureIds: z.array(z.string()),
  evidenceIds: z.array(z.string()),
  observationClassification: observationSchema,
  confidence: confidenceSchema,
  relevance: z.enum(OBSERVATION_RELEVANCE_KINDS).optional(),
  analysisLimitations: z.array(z.string()).optional(),
  approvalStatus: z.literal('not-applicable'),
});

const featureSchema = z.object({
  id: z.string().min(1),
  revision: z.number().int().nonnegative(),
  name: z.string().min(1),
  description: z.string().min(1),
  domain: z.string().optional(),
  module: z.string().optional(),
  scope: z.string().optional(),
  actors: z.array(z.string()).optional(),
  entryPoints: z.array(z.string()).optional(),
  frontendSymbolRefs: z.array(z.string()).optional(),
  apiOperations: z.array(z.string()).optional(),
  backendSymbolRefs: z.array(z.string()).optional(),
  dtoRefs: z.array(z.string()).optional(),
  persistenceRefs: z.array(z.string()).optional(),
  businessRuleIds: z.array(z.string()),
  requirementIds: z.array(z.string()),
  testIds: z.array(z.string()),
  evidenceIds: z.array(z.string()),
  confidence: confidenceSchema,
  observationClassification: observationSchema,
  candidateStatus: z.enum(FEATURE_CANDIDATE_STATUSES).optional(),
  featureKind: z.enum(FEATURE_KINDS).optional(),
  parentFeatureId: z.string().optional(),
  discoveryAnchorIds: z.array(z.string()).optional(),
  discoveryReasons: z.array(z.string()).optional(),
  sharedDependencyRefs: z.array(z.string()).optional(),
  unresolvedRelationshipNotes: z.array(z.string()).optional(),
  exclusions: z.array(z.string()).optional(),
  linkedCandidateFeatureIds: z.array(z.string()).optional(),
  humanProvenance: z
    .object({
      definedBy: z.string().min(1),
      definedAt: z.string().min(1),
      note: z.string().optional(),
    })
    .optional(),
});

const approvalSchema = z.object({
  approvedBy: z.string().min(1),
  approvedAt: z.string().min(1),
  source: z.enum(['human', 'imported-approved-source']),
  note: z.string().optional(),
});

const requirementSchema = z
  .object({
    id: z.string().regex(/^req:/),
    revision: z.number().int().nonnegative(),
    statement: z.string().min(1),
    acceptanceCriteria: z.array(z.string()),
    status: z.enum(REQUIREMENT_STATUSES),
    approval: approvalSchema.optional(),
    featureIds: z.array(z.string()),
    businessRuleIds: z.array(z.string()),
    testIds: z.array(z.string()),
    supersedesRequirementId: z.string().optional(),
    supersededByRequirementId: z.string().optional(),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    title: z.string().optional(),
    businessRationale: z.string().optional(),
    actors: z.array(z.string()).optional(),
    preconditions: z.array(z.string()).optional(),
    trigger: z.string().optional(),
    expectedBehavior: z.string().optional(),
    rejectedBehavior: z.string().optional(),
    priority: z.enum(['critical', 'high', 'medium', 'low']).optional(),
    nonMachineComparableCriteriaIndexes: z.array(z.number().int().nonnegative()).optional(),
    structuredAcceptance: z.array(structuredConditionSchema).optional(),
    revisionHistoryIds: z.array(z.string()).optional(),
  })
  .superRefine((req, ctx) => {
    if (req.status === 'approved' && !req.approval) {
      ctx.addIssue({
        code: 'custom',
        message: 'Approved requirements must include approval provenance.',
        path: ['approval'],
      });
    }
    if (req.status !== 'approved' && req.approval) {
      // Draft may carry proposed approval metadata only when status is approved.
      // Allow deprecated/superseded to retain historical approval.
      if (req.status === 'draft') {
        ctx.addIssue({
          code: 'custom',
          message: 'Draft requirements must not carry approval provenance.',
          path: ['approval'],
        });
      }
    }
  });

const relationshipSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(RELATIONSHIP_KINDS),
  fromId: z.string().min(1),
  toId: z.string().min(1),
  origin: z.enum(RELATIONSHIP_ORIGINS),
  confidence: confidenceSchema,
  evidenceIds: z.array(z.string()).optional(),
  note: z.string().optional(),
  claimsRequirementSatisfaction: z.boolean().optional(),
});

const diagnosticSchema = z.object({
  code: z.string().min(1),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string().min(1),
  relatedIds: z.array(z.string()).optional(),
});

const identitySchema = z.object({
  projectId: z.string().min(1),
  projectName: z.string().min(1),
  sourceSnapshotId: z.string().min(1),
  sourceSnapshotContentHash: z.string().optional(),
  graphSchemaVersion: z.string().min(1),
  sourceChunkSchemaVersion: z.string().optional(),
  analyzerVersions: z.record(z.string(), z.string()).optional(),
});

export const documentationSnapshotSchema = z.object({
  schemaVersion: z.literal(DOCUMENTATION_SCHEMA_VERSION),
  identity: identitySchema,
  documentationRevision: z.number().int().nonnegative(),
  createdAt: z.string().min(1),
  features: z.array(featureSchema),
  businessRules: z.array(businessRuleSchema),
  requirements: z.array(requirementSchema),
  evidence: z.array(evidenceSchema),
  tests: z.array(testSchema),
  relationships: z.array(relationshipSchema),
  diagnostics: z.array(diagnosticSchema),
  unresolvedNotes: z.array(z.string()),
  analysisLimitations: z.array(z.string()),
});

export const documentationArtifactSchema = z.object({
  snapshot: documentationSnapshotSchema,
  execution: z
    .object({
      generatedAt: z.string().optional(),
      generator: z.string().optional(),
      wallClockMs: z.number().optional(),
      hostHints: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
});

export class DocumentationValidationError extends Error {
  readonly issues: readonly string[];

  constructor(message: string, issues: readonly string[]) {
    super(message);
    this.name = 'DocumentationValidationError';
    this.issues = issues;
  }
}

function uniqueIds(label: string, ids: readonly string[], issues: string[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) issues.push(`Duplicate ${label} id: ${id}`);
    seen.add(id);
  }
}

function assertRefs(
  label: string,
  refs: readonly string[],
  known: ReadonlySet<string>,
  issues: string[],
): void {
  for (const id of refs) {
    if (!known.has(id)) issues.push(`${label} references missing id: ${id}`);
  }
}

/**
 * Validates schema shape plus referential integrity and approval rules.
 * Rejects malformed artifacts; does not mutate input.
 */
export function validateDocumentationArtifact(
  input: unknown,
  options?: {
    readonly expectedSourceSnapshotId?: string;
    readonly knownSourceFileHashes?: Readonly<Record<string, string>>;
  },
): DocumentationArtifact {
  const parsed = documentationArtifactSchema.safeParse(input);
  if (!parsed.success) {
    throw new DocumentationValidationError(
      'Documentation artifact failed schema validation.',
      parsed.error.issues.map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`),
    );
  }

  const artifact = parsed.data as DocumentationArtifact;
  const snapshot = artifact.snapshot;
  const issues: string[] = [];

  uniqueIds(
    'feature',
    snapshot.features.map((f) => f.id),
    issues,
  );
  uniqueIds(
    'businessRule',
    snapshot.businessRules.map((r) => r.id),
    issues,
  );
  uniqueIds(
    'requirement',
    snapshot.requirements.map((r) => r.id),
    issues,
  );
  uniqueIds(
    'evidence',
    snapshot.evidence.map((e) => e.id),
    issues,
  );
  uniqueIds(
    'test',
    snapshot.tests.map((t) => t.id),
    issues,
  );
  uniqueIds(
    'relationship',
    snapshot.relationships.map((r) => r.id),
    issues,
  );

  const featureIds = new Set(snapshot.features.map((f) => f.id));
  const ruleIds = new Set(snapshot.businessRules.map((r) => r.id));
  const reqIds = new Set(snapshot.requirements.map((r) => r.id));
  const evidenceIds = new Set(snapshot.evidence.map((e) => e.id));
  const testIds = new Set(snapshot.tests.map((t) => t.id));

  for (const feature of snapshot.features) {
    assertRefs(`Feature ${feature.id} businessRuleIds`, feature.businessRuleIds, ruleIds, issues);
    assertRefs(`Feature ${feature.id} requirementIds`, feature.requirementIds, reqIds, issues);
    assertRefs(`Feature ${feature.id} testIds`, feature.testIds, testIds, issues);
    assertRefs(`Feature ${feature.id} evidenceIds`, feature.evidenceIds, evidenceIds, issues);
  }

  for (const rule of snapshot.businessRules) {
    assertRefs(`Rule ${rule.id} featureIds`, rule.featureIds, featureIds, issues);
    assertRefs(`Rule ${rule.id} evidenceIds`, rule.evidenceIds, evidenceIds, issues);
    if (rule.observationClassification === 'observed' && rule.evidenceIds.length === 0) {
      issues.push(`Observed rule ${rule.id} must reference evidence.`);
    }
    if (rule.condition && rule.condition.kind === 'opaque') {
      assertRefs(`Rule ${rule.id} opaque condition`, rule.condition.evidenceIds, evidenceIds, issues);
    }
  }

  for (const req of snapshot.requirements) {
    assertRefs(`Requirement ${req.id} featureIds`, req.featureIds, featureIds, issues);
    assertRefs(`Requirement ${req.id} businessRuleIds`, req.businessRuleIds, ruleIds, issues);
    assertRefs(`Requirement ${req.id} testIds`, req.testIds, testIds, issues);
    if (req.supersedesRequirementId && !reqIds.has(req.supersedesRequirementId)) {
      issues.push(`Requirement ${req.id} supersedes missing id ${req.supersedesRequirementId}`);
    }
    if (req.supersededByRequirementId && !reqIds.has(req.supersededByRequirementId)) {
      issues.push(
        `Requirement ${req.id} supersededBy missing id ${req.supersededByRequirementId}`,
      );
    }
  }

  for (const test of snapshot.tests) {
    assertRefs(`Test ${test.id} featureIds`, test.featureIds, featureIds, issues);
    assertRefs(`Test ${test.id} ruleIds`, test.ruleIds, ruleIds, issues);
    assertRefs(`Test ${test.id} requirementIds`, test.requirementIds, reqIds, issues);
    assertRefs(`Test ${test.id} evidenceIds`, test.evidenceIds, evidenceIds, issues);
  }

  for (const rel of snapshot.relationships) {
    const known = new Set([...featureIds, ...ruleIds, ...reqIds, ...evidenceIds, ...testIds]);
    if (!known.has(rel.fromId)) issues.push(`Relationship ${rel.id} fromId missing: ${rel.fromId}`);
    if (!known.has(rel.toId)) issues.push(`Relationship ${rel.id} toId missing: ${rel.toId}`);
    if (rel.evidenceIds) {
      assertRefs(`Relationship ${rel.id} evidenceIds`, rel.evidenceIds, evidenceIds, issues);
    }
    if (
      rel.kind === 'observed-rule-associated-with-requirement' &&
      rel.claimsRequirementSatisfaction === true &&
      rel.origin !== 'human-approved'
    ) {
      issues.push(
        `Relationship ${rel.id} cannot claim requirement satisfaction without human-approved origin.`,
      );
    }
  }

  if (
    options?.expectedSourceSnapshotId &&
    snapshot.identity.sourceSnapshotId !== options.expectedSourceSnapshotId
  ) {
    issues.push(
      `Source snapshot mismatch: expected ${options.expectedSourceSnapshotId}, got ${snapshot.identity.sourceSnapshotId}`,
    );
  }

  if (options?.knownSourceFileHashes) {
    for (const ev of snapshot.evidence) {
      if (!ev.file || !ev.sourceFileHash) continue;
      const expected = options.knownSourceFileHashes[ev.file];
      if (expected && expected !== ev.sourceFileHash) {
        if (ev.freshness !== 'stale') {
          issues.push(
            `Evidence ${ev.id} sourceFileHash mismatch for ${ev.file} but freshness is ${ev.freshness} (expected stale).`,
          );
        }
      }
    }
  }

  for (const ev of snapshot.evidence) {
    if (ev.redactedExcerpt && !ev.untrustedSourceData) {
      issues.push(`Evidence ${ev.id} with excerpt must set untrustedSourceData: true.`);
    }
    if (ev.freshness === 'stale' && !ev.note && !ev.unresolvedReason) {
      issues.push(`Stale evidence ${ev.id} should record a note or unresolvedReason.`);
    }
  }

  if (issues.length > 0) {
    throw new DocumentationValidationError(
      'Documentation artifact failed integrity validation.',
      issues,
    );
  }

  return artifact;
}

export function validateDocumentationSnapshot(
  input: unknown,
  options?: Parameters<typeof validateDocumentationArtifact>[1],
): DocumentationSnapshot {
  return validateDocumentationArtifact({ snapshot: input }, options).snapshot;
}
