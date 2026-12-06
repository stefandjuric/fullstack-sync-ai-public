import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSourceInventory,
  detectDocumentationDrift,
  discoverFeaturesToDocumentation,
  serializeDocumentationArtifact,
  writeDocumentationArtifactFile,
  type ApprovedRequirement,
  type DocumentationSnapshot,
  type RequirementAssociationRecord,
} from '@fssync/docs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const sourceFixture = path.join(repoRoot, 'fixtures/docs-feature-discovery-fixture');

/**
 * Disposable React+ASP.NET documentation fixture with current + baseline artifacts,
 * associations, and a stored drift report. Does not execute the target application.
 */
export function prepareDocumentationMcpFixture(): {
  readonly projectRoot: string;
  readonly currentPath: string;
  readonly baselinePath: string;
  readonly associationsPath: string;
  readonly driftPath: string;
  readonly approved: ApprovedRequirement;
  readonly snapshot: DocumentationSnapshot;
} {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f97-'));
  fs.cpSync(sourceFixture, projectRoot, { recursive: true });

  const approved = JSON.parse(
    fs.readFileSync(
      path.join(projectRoot, 'approved-requirements/req-no-republish.json'),
      'utf8',
    ),
  ) as ApprovedRequirement;

  const inventory = buildSourceInventory({
    projectRoot,
    sourceSnapshotId: 'docs-mcp-v1',
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    configPath: 'fssync.config.json',
  });

  const discovery = discoverFeaturesToDocumentation({
    projectRoot,
    sourceSnapshotId: 'docs-mcp-v1',
    projectId: 'proj:docs-feature-discovery',
    projectName: 'docs-mcp-fixture',
    frontendRoot: 'web',
    frontendTsconfig: 'web/tsconfig.json',
    backendRoot: path.join(projectRoot, 'api'),
    openApiPath: 'openapi.json',
    csharpAnalyzer: 'auto',
    approvedRequirements: [approved],
    configPath: path.join(projectRoot, 'fssync.config.json'),
  });

  const snapshot: DocumentationSnapshot = {
    ...discovery.artifact.snapshot,
    identity: {
      ...discovery.artifact.snapshot.identity,
      sourceSnapshotContentHash: inventory.inventoryContentHash,
    },
    features: [
      ...discovery.artifact.snapshot.features,
      {
        id: 'feat:human-admin-publish',
        revision: 1,
        name: 'Human-defined admin publish',
        description: 'Explicit human feature for MCP fixture.',
        domain: 'editorial',
        module: 'admin',
        businessRuleIds: [],
        requirementIds: [approved.id],
        testIds: [],
        evidenceIds: [],
        confidence: 'high',
        observationClassification: 'observed',
        candidateStatus: 'human-defined',
        featureKind: 'feature',
        apiOperations: ['POST /api/admin/content/{id}/publish'],
        humanProvenance: {
          definedBy: 'fixture',
          definedAt: '1970-01-01T00:00:00.000Z',
          note: 'Synthetic approval metadata for MCP tests only.',
        },
      },
    ],
  };

  const docsDir = path.join(projectRoot, '.fssync/documentation');
  fs.mkdirSync(docsDir, { recursive: true });
  const currentPath = path.join(docsDir, 'current.json');
  const baselinePath = path.join(docsDir, 'baseline.json');
  const associationsPath = path.join(docsDir, 'associations.json');
  const driftPath = path.join(docsDir, 'latest-drift.json');

  const currentArtifact = { snapshot, execution: { generator: 'f9.7-fixture', generatedAt: '1970-01-01T00:00:00.000Z' } };
  writeDocumentationArtifactFile(currentPath, currentArtifact, { rootDir: projectRoot });

  // Baseline: drop authorization observations to create known drift (keep referential integrity)
  const baselineRules = snapshot.businessRules.filter((r) => r.category !== 'authorization');
  const baselineRuleIds = new Set(baselineRules.map((r) => r.id));
  const baselineSnapshot: DocumentationSnapshot = {
    ...snapshot,
    identity: { ...snapshot.identity, sourceSnapshotId: 'docs-mcp-v0' },
    documentationRevision: Math.max(1, snapshot.documentationRevision - 1),
    businessRules: baselineRules,
    features: snapshot.features.map((f) => ({
      ...f,
      businessRuleIds: f.businessRuleIds.filter((id) => baselineRuleIds.has(id)),
    })),
    relationships: snapshot.relationships.filter(
      (rel) =>
        (baselineRuleIds.has(rel.fromId) ||
          snapshot.features.some((f) => f.id === rel.fromId) ||
          snapshot.requirements.some((r) => r.id === rel.fromId) ||
          snapshot.evidence.some((e) => e.id === rel.fromId) ||
          snapshot.tests.some((t) => t.id === rel.fromId)) &&
        (baselineRuleIds.has(rel.toId) ||
          snapshot.features.some((f) => f.id === rel.toId) ||
          snapshot.requirements.some((r) => r.id === rel.toId) ||
          snapshot.evidence.some((e) => e.id === rel.toId) ||
          snapshot.tests.some((t) => t.id === rel.toId)),
    ),
  };
  writeDocumentationArtifactFile(
    baselinePath,
    { snapshot: baselineSnapshot },
    { rootDir: projectRoot },
  );

  const ruleId = snapshot.businessRules[0]?.id ?? 'rule:missing';
  const associations: RequirementAssociationRecord[] = [
    {
      id: 'assoc:accepted-1',
      kind: 'requirement-rule',
      requirementId: approved.id,
      requirementRevision: approved.revision,
      targetId: ruleId,
      origin: 'human-approved',
      reviewStatus: 'accepted',
      confidence: 'high',
      evidenceIds: snapshot.businessRules[0]?.evidenceIds.slice(0, 1),
      claimsRequirementSatisfaction: false,
    },
    {
      id: 'assoc:proposed-1',
      kind: 'requirement-feature',
      requirementId: approved.id,
      requirementRevision: approved.revision,
      targetId: 'feat:human-admin-publish',
      origin: 'suggested',
      reviewStatus: 'proposed',
      confidence: 'medium',
      claimsRequirementSatisfaction: false,
    },
    {
      id: 'assoc:rejected-1',
      kind: 'requirement-rule',
      requirementId: approved.id,
      requirementRevision: approved.revision,
      targetId: ruleId,
      origin: 'rejected',
      reviewStatus: 'rejected',
      confidence: 'low',
      claimsRequirementSatisfaction: false,
      note: 'Rejected association retained for MCP filtering tests.',
    },
  ];
  fs.writeFileSync(associationsPath, `${JSON.stringify({ associations }, null, 2)}\n`);

  const drift = detectDocumentationDrift({
    baseline: baselineSnapshot,
    candidate: snapshot,
    candidateAssociations: associations,
  });
  fs.writeFileSync(driftPath, `${JSON.stringify(drift, null, 2)}\n`);

  // Ensure serialize path is exercised for determinism checks
  void serializeDocumentationArtifact(currentArtifact);

  return {
    projectRoot,
    currentPath,
    baselinePath,
    associationsPath,
    driftPath,
    approved,
    snapshot,
  };
}
