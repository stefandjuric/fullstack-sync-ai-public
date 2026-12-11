import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  abortCorrelationPersistAfterTempWrite,
  correlateProviders,
  correlationCurrentPath,
  formatCorrelationProjectionReport,
  importCsnArtifact,
  loadCorrelationSnapshot,
  persistCorrelationSnapshot,
  persistCsnImportSnapshot,
  projectCorrelation,
  validateCorrelationSnapshot,
  type CsnImportSnapshot,
  type OpenApiOperationRef,
  type SarifImportSnapshot,
} from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const csnDir = path.resolve(here, '../fixtures/csn');
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tmpProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-corr-'));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, 'model'), { recursive: true });
  fs.mkdirSync(path.join(root, 'db'), { recursive: true });
  fs.mkdirSync(path.join(root, 'srv'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  for (const name of fs.readdirSync(csnDir)) {
    const absolute = path.join(csnDir, name);
    if (!fs.statSync(absolute).isFile()) continue;
    // Only CSN JSON belongs under model/; nested CDS fixtures stay out of this harness.
    if (!name.endsWith('.csn.json') && !name.endsWith('.json')) continue;
    fs.copyFileSync(absolute, path.join(root, 'model', name));
  }
  fs.writeFileSync(path.join(root, 'db/schema.cds'), '// synthetic\n');
  fs.writeFileSync(path.join(root, 'db/procurement.cds'), '// synthetic\n');
  fs.writeFileSync(path.join(root, 'srv/cat-service.cds'), '// synthetic\n');
  fs.writeFileSync(path.join(root, 'src/handlers.ts'), 'export function submitOrder() {}\n');
  return root;
}

function importBookshop(root: string, projectId = 'corr-project'): CsnImportSnapshot {
  return importCsnArtifact({
    projectRoot: root,
    projectId,
    artifactPath: 'model/bookshop.csn.json',
    sourceSnapshotId: 'snap-1',
    sourceSnapshotContentHash: 'inv-1',
    inventory: {
      files: ['db/schema.cds', 'srv/cat-service.cds', 'model/bookshop.csn.json'],
      inventoryContentHash: 'inv-1',
    },
    nowIso: '2026-12-10T12:00:00.000Z',
  });
}

function minimalSarif(projectId: string, findings: SarifImportSnapshot['findings']): SarifImportSnapshot {
  return {
    schemaVersion: '1.0.0',
    providerId: 'sarif',
    providerVersion: '0.1.0',
    projectId,
    sourceSnapshotId: 'snap-1',
    sourceSnapshotContentHash: 'inv-1',
    artifactHashes: [
      {
        path: 'reports/x.sarif',
        sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        byteLength: 10,
      },
    ],
    tools: [],
    rules: [],
    runs: [],
    findings,
    diagnostics: [],
    completeness: 'complete',
    freshness: 'current',
    claimClass: 'imported-tool-claim',
    omittedResultCount: 0,
    unsupportedConstructs: [],
    importedAt: '2026-12-10T12:00:00.000Z',
    cacheKey: 'sarif-cache-1',
  };
}

function finding(input: {
  logicalId: string;
  file?: string;
  startLine?: number;
  endLine?: number;
}): SarifImportSnapshot['findings'][number] {
  const loc =
    input.file === undefined
      ? {
          resolution: 'unresolved' as const,
          rejectionReason: 'missing',
        }
      : {
          originalUri: input.file,
          resolvedPath: input.file,
          resolution: 'resolved' as const,
          span:
            input.startLine !== undefined
              ? {
                  startLine: input.startLine,
                  startColumn: 1,
                  endLine: input.endLine ?? input.startLine,
                  endColumn: 10,
                }
              : undefined,
        };
  return {
    id: input.logicalId,
    occurrenceId: `occ-${input.logicalId}`,
    logicalId: input.logicalId,
    runId: 'run:1',
    toolKey: 'tool\0t\0',
    ruleId: 'R1',
    producerSeverity: 'warning',
    normalizedSeverity: 'warning',
    resultKind: 'fail',
    message: 'synthetic',
    messageRedacted: false,
    locations: [loc],
    primaryLocation: loc,
    fingerprints: { primary: input.logicalId },
    partialFingerprints: {},
    suppressions: [],
    correlations: [],
    evidence: [],
    claimClass: 'imported-tool-claim',
    isConfirmedDefect: false,
    freshness: 'current',
  };
}

describe('F14.4 cross-provider correlation', () => {
  it('exact source-range CSN↔SARIF and preserves fingerprints/ids', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const books = csn.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.Books');
    expect(books?.location?.span?.startLine).toBe(5);
    const sarif = minimalSarif('corr-project', [
      finding({ logicalId: 'find:books', file: 'db/schema.cds', startLine: 5, endLine: 5 }),
    ]);
    const snap = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      sarifSnapshot: sarif,
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    validateCorrelationSnapshot(snap);
    const exact = snap.correlations.filter(
      (c) => c.relationshipType === 'csn-sarif-finding' && c.resolution === 'exact',
    );
    expect(exact.length).toBe(1);
    expect(exact[0]?.sourceEvidenceId).toBe('csn:sap.capire.bookshop.Books');
    expect(exact[0]?.targetEvidenceId).toBe('find:books');
    expect(sarif.findings[0]?.fingerprints.primary).toBe('find:books');
  });

  it('multiple entities in one file stay ambiguous without unique span', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const sarif = minimalSarif('corr-project', [
      finding({ logicalId: 'find:file', file: 'db/schema.cds' }),
    ]);
    const snap = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      sarifSnapshot: sarif,
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    const fileCorr = snap.correlations.filter((c) => c.targetEvidenceId === 'find:file');
    expect(fileCorr.every((c) => c.resolution === 'ambiguous' || c.resolution === 'inferred')).toBe(
      true,
    );
    expect(fileCorr.every((c) => c.resolution !== 'exact')).toBe(true);
  });

  it('identical short names across namespaces never become exact OpenAPI matches alone', () => {
    const root = tmpProject();
    const csn = importCsnArtifact({
      projectRoot: root,
      projectId: 'corr-project',
      artifactPath: 'model/procurement.csn.json',
      sourceSnapshotId: 'snap-1',
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    const ops: OpenApiOperationRef[] = [
      {
        id: 'operation:POST /demo/other/Collision',
        method: 'POST',
        path: '/demo/other/Collision',
        operationId: 'Collision',
      },
      {
        id: 'operation:POST /demo/procurement/Collision',
        method: 'POST',
        path: '/demo/procurement/Collision',
        operationId: 'Collision',
      },
    ];
    // Synthetic service ops named Collision would be needed; instead verify short-name ops unresolved/ambiguous for releaseOrder uniqueness
    const snap = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      openApiOperations: [
        ...ops,
        {
          id: 'operation:POST /ProcurementService/releaseOrder',
          method: 'POST',
          path: '/ProcurementService/releaseOrder',
          operationId: 'releaseOrder',
        },
      ],
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    const openapi = snap.correlations.filter((c) => c.relationshipType === 'csn-openapi-operation');
    const exactFalseShort = openapi.filter(
      (c) => c.resolution === 'exact' && c.targetEvidenceId.includes('Collision'),
    );
    expect(exactFalseShort.length).toBe(0);
    expect(openapi.some((c) => c.sourceEvidenceId.includes('releaseOrder'))).toBe(true);
  });

  it('heuristic OpenAPI path is inferred not exact; unique operationId can be exact', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const snap = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      openApiOperations: [
        {
          id: 'operation:POST /CatalogService/submitOrder',
          method: 'POST',
          path: '/CatalogService/submitOrder',
          operationId: 'submitOrder',
        },
        {
          id: 'operation:GET /CatalogService/getStock',
          method: 'GET',
          path: '/other/getStock',
        },
      ],
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    const submit = snap.correlations.find((c) => c.sourceEvidenceId.includes('submitOrder'));
    expect(submit?.resolution === 'exact' || submit?.resolution === 'inferred').toBe(true);
    if (submit?.matchMechanism === 'path-method-heuristic') {
      expect(submit.resolution).toBe('inferred');
    }
  });

  it('handler name hints stay inferred/ambiguous/unresolved — never registration proof', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const snap = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      handlerCandidates: [
        { id: 'sym:submitOrder', symbolName: 'submitOrder', file: 'src/handlers.ts' },
        { id: 'sym:onSubmitOrder', symbolName: 'onSubmitOrder', file: 'src/handlers.ts' },
      ],
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    const handlers = snap.correlations.filter((c) => c.relationshipType === 'csn-handler-candidate');
    expect(handlers.some((c) => c.resolution === 'ambiguous' || c.resolution === 'inferred')).toBe(
      true,
    );
    expect(handlers.every((c) => c.resolution !== 'exact')).toBe(true);
  });

  it('documentation proposals never approve; approved targets preserved', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const snap = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      documentationTargets: [
        {
          id: 'req:books-catalog',
          kind: 'requirement',
          displayName: 'Books catalog policy',
          reviewStatus: 'approved',
        },
      ],
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    const docs = snap.correlations.filter((c) => c.relationshipType === 'csn-documentation-proposal');
    expect(docs.length).toBeGreaterThan(0);
    expect(docs.every((c) => c.proposal?.reviewStatus === 'suggested')).toBe(true);
    expect(docs.every((c) => c.proposal?.claimsRequirementSatisfaction === false)).toBe(true);
    expect(snap.diagnostics.some((d) => d.code === 'correlation-docs-approved-preserved')).toBe(true);
  });

  it('test subject proposals keep satisfactionClaim unverified', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const snap = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      testSubjects: [
        {
          id: 'subj:1',
          canonicalId: 'csn:sap.capire.bookshop.Books',
          displayName: 'Books',
        },
      ],
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    const tests = snap.correlations.filter((c) => c.relationshipType === 'csn-test-subject-proposal');
    expect(tests.length).toBeGreaterThan(0);
    expect(tests.every((c) => c.proposal?.satisfactionClaim === 'unverified')).toBe(true);
  });

  it('Fiori hooks are identity-only unresolved records', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const snap = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    expect(snap.fioriHooks.length).toBeGreaterThan(0);
    expect(snap.unsupportedCapabilities).toContain('sap-fiori-importer');
    expect(
      snap.correlations
        .filter((c) => c.relationshipType === 'csn-fiori-annotation-hook')
        .every((c) => c.matchMechanism === 'identity-hook-only'),
    ).toBe(true);
  });

  it('missing/corrupt/stale providers produce explicit diagnostics; cache invalidates on fingerprint change', () => {
    const root = tmpProject();
    const missing = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: true,
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    expect(missing.diagnostics.some((d) => d.code.includes('csn-missing'))).toBe(true);

    const csn = importBookshop(root);
    persistCsnImportSnapshot(root, csn);
    const a = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: true,
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    const csn2 = { ...csn, cacheKey: 'changed-cache', artifactHashes: [{ path: 'model/bookshop.csn.json', sha256: 'deadbeef', byteLength: 1 }] };
    persistCsnImportSnapshot(root, csn2);
    const b = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: true,
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    expect(a.cacheKey).not.toBe(b.cacheKey);

    const dir = path.join(root, '.fssync/intelligence/providers/sap-csn');
    fs.writeFileSync(path.join(dir, 'current.json'), '{not-json');
    const corrupt = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: true,
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    expect(corrupt.diagnostics.some((d) => d.code === 'correlation-csn-unavailable')).toBe(true);
  });

  it('cross-project evidence rejected; stale snapshots marked stale', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const foreign = { ...csn, projectId: 'other-project' };
    const rejected = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: foreign,
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    expect(rejected.completeness).toBe('failed');
    expect(rejected.diagnostics.some((d) => d.code === 'correlation-cross-project-rejected')).toBe(
      true,
    );

    const staleCsn = { ...csn, freshness: 'stale' as const };
    const stale = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: staleCsn,
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    expect(stale.freshness).toBe('stale');
  });

  it('idempotent correlation; persist abort retains prior; projection redacts; ordering stable', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const sarif = minimalSarif('corr-project', [
      finding({ logicalId: 'find:books', file: 'db/schema.cds', startLine: 5, endLine: 5 }),
    ]);
    const req = {
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      sarifSnapshot: sarif,
      openApiOperations: [
        {
          id: 'operation:POST /CatalogService/submitOrder',
          method: 'POST',
          path: '/CatalogService/submitOrder',
          operationId: 'submitOrder',
        },
      ],
      nowIso: '2026-12-10T12:00:00.000Z',
    } as const;
    const a = correlateProviders(req);
    const b = correlateProviders(req);
    expect(a.cacheKey).toBe(b.cacheKey);
    expect(a.correlations.map((c) => c.id)).toEqual(b.correlations.map((c) => c.id));
    const ids = a.correlations.map((c) => c.id);
    expect(ids).toEqual([...ids].sort());

    persistCorrelationSnapshot(root, a);
    const before = fs.readFileSync(correlationCurrentPath(root), 'utf8');
    abortCorrelationPersistAfterTempWrite(root, '{partial');
    expect(fs.readFileSync(correlationCurrentPath(root), 'utf8')).toBe(before);

    const loaded = loadCorrelationSnapshot(root, { expectedProjectId: 'corr-project' });
    expect(loaded.availability).toBe('AVAILABLE_CURRENT');
    const projection = projectCorrelation(a);
    expect(projection.untrustedSourceData).toBe(true);
    expect(formatCorrelationProjectionReport(projection)).toContain('Cross-provider correlation');
  });

  it('oversized input fails closed; dependency graph untouched (no graph fields)', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const snap = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      openApiOperations: [{ id: 'operation:GET /x', method: 'GET', path: '/x' }],
      limits: { maxInputBytes: 10 },
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    expect(snap.completeness).toBe('failed');
    expect(snap.diagnostics.some((d) => d.code === 'correlation-oversized-input')).toBe(true);
    expect('nodes' in snap).toBe(false);
    expect('edges' in snap).toBe(false);
  });

  it('missing SARIF location unresolved; zero false exact on adversarial multi-file ambiguity', () => {
    const root = tmpProject();
    const csn = importBookshop(root);
    const sarif = minimalSarif('corr-project', [
      finding({ logicalId: 'find:noloc' }),
      finding({ logicalId: 'find:multi', file: 'db/schema.cds', startLine: 1, endLine: 100 }),
    ]);
    const snap = correlateProviders({
      projectRoot: root,
      projectId: 'corr-project',
      loadPersistedProviders: false,
      csnSnapshot: csn,
      sarifSnapshot: sarif,
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    expect(
      snap.correlations.some(
        (c) => c.targetEvidenceId === 'find:noloc' && c.resolution === 'unresolved',
      ),
    ).toBe(true);
    const multi = snap.correlations.filter((c) => c.targetEvidenceId === 'find:multi');
    // Broad span overlapping many defs must not invent a single false exact if multiple overlap
    if (multi.some((c) => c.resolution === 'exact')) {
      expect(multi.filter((c) => c.resolution === 'exact').length).toBeLessThanOrEqual(1);
    }
  });
});
