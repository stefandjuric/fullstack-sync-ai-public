import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, type FssyncConfig } from '@fssync/core';
import {
  acquireSapCapDocsSnapshot,
  assessCapHandlerFreshness,
  assessProviderLifecycle,
  buildIsolatedProviderEnv,
  correlateProviders,
  formatIncrementalRefreshReport,
  importCapHandlers,
  importCsnArtifact,
  importODataArtifacts,
  importSarifArtifact,
  loadCapHandlerSnapshot,
  loadCorrelationSnapshot,
  loadCsnImportSnapshot,
  loadODataArtifactInventory,
  loadProviderLifecycleStatus,
  loadSapCapDocsImportSnapshot,
  loadSarifImportSnapshot,
  persistCapHandlerSnapshot,
  persistCorrelationSnapshot,
  persistCsnImportSnapshot,
  persistODataImportSnapshot,
  persistProviderLifecycleStatus,
  persistSarifImportSnapshot,
  projectIncrementalRefresh,
  refreshIncrementalIntelligence,
  SAP_CAP_DOCS_PROVIDER_ID,
  sapCapDocsLiveRejectedMessage,
  sapCapDocsNotProvisionedMessage,
  type LifecycleProviderId,
  type ProviderLifecycleConfig,
} from '@fssync/intelligence';
import {
  collectConfiguredArtifactPaths,
  fingerprintPaths,
  loadIntelligenceProviderConfig,
  mergeProviderConfig,
  resolveIntelligenceProjectId,
  toPosix,
} from './helpers.js';
import {
  renderCorrelateConsole,
  renderDiscoverConsole,
  renderHandlersConsole,
  renderImportConsole,
  renderIntelligenceStatusConsole,
  renderRefreshConsole,
} from './render.js';

export type IntelligenceFormat = 'console' | 'json';

export interface IntelligenceCommandOptions {
  readonly projectRoot: string;
  readonly config?: string;
  readonly intelligenceConfig?: string;
  readonly format: IntelligenceFormat;
  readonly enableDiscovery?: boolean;
  readonly dryRun?: boolean;
  readonly force?: boolean;
  readonly provider?: string;
  readonly providers?: readonly string[];
  readonly artifacts?: readonly string[];
  readonly sarif?: readonly string[];
  readonly csn?: string;
  readonly odata?: readonly string[];
  readonly correlate?: boolean;
  readonly skipCorrelation?: boolean;
  /** Explicit SNAPSHOT acquisition authorization for SAP CAP docs. */
  readonly authorizeSnapshot?: boolean;
  /** Provisioned SAP CAP MCP directory (contains node_modules/@cap-js/mcp-server). */
  readonly sapMcpDir?: string;
  /** JSON file of { queryId, query, maxResults? }[] for SNAPSHOT acquisition. */
  readonly queriesFile?: string;
  readonly offline?: boolean;
}

function tryLoadFssyncConfig(projectRoot: string, configRel?: string): FssyncConfig | undefined {
  const configPath = path.resolve(projectRoot, configRel ?? 'fssync.config.json');
  if (!fs.existsSync(configPath)) return undefined;
  return loadConfig(configPath);
}

function resolveContext(options: IntelligenceCommandOptions): {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly providerConfig: ProviderLifecycleConfig;
  readonly enableAutomaticDiscovery: boolean;
  readonly intelligenceConfigPath?: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash: string;
} {
  const projectRoot = path.resolve(options.projectRoot);
  const fssyncConfig = tryLoadFssyncConfig(projectRoot, options.config);
  const projectId = resolveIntelligenceProjectId(projectRoot, fssyncConfig);
  const loaded = loadIntelligenceProviderConfig(projectRoot, options.intelligenceConfig);
  const providerConfig = mergeProviderConfig(loaded.config, {
    sarif: options.sarif,
    csn: options.csn,
    odata: options.odata,
  });
  const enableAutomaticDiscovery =
    options.enableDiscovery === true || loaded.enableAutomaticDiscovery;
  const artifactPaths = collectConfiguredArtifactPaths(providerConfig);
  const sourceSnapshotContentHash =
    artifactPaths.length > 0
      ? fingerprintPaths(projectRoot, artifactPaths)
      : fingerprintPaths(projectRoot, [options.config ?? 'fssync.config.json']);
  return {
    projectRoot,
    projectId,
    providerConfig,
    enableAutomaticDiscovery,
    intelligenceConfigPath: loaded.path,
    sourceSnapshotId: 'cli-intelligence',
    sourceSnapshotContentHash,
  };
}

function parseProviderId(raw: string | undefined): 'sarif' | 'sap-csn' | 'sap-odata' {
  if (!raw) throw new Error('Missing --provider (expected sarif, sap-csn, or sap-odata).');
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'sarif') return 'sarif';
  if (normalized === 'sap-csn' || normalized === 'csn') return 'sap-csn';
  if (normalized === 'sap-odata' || normalized === 'odata') return 'sap-odata';
  throw new Error(
    `Unknown --provider "${raw}". Expected sarif, sap-csn, or sap-odata.`,
  );
}

function parseProviderFilter(
  values: readonly string[] | undefined,
): LifecycleProviderId[] | undefined {
  if (!values || values.length === 0) return undefined;
  return values.map((v) => parseProviderId(v));
}

export function runIntelligenceDiscover(options: IntelligenceCommandOptions): number {
  const ctx = resolveContext(options);
  const status = assessProviderLifecycle({
    projectRoot: ctx.projectRoot,
    projectId: ctx.projectId,
    sourceSnapshotId: ctx.sourceSnapshotId,
    sourceSnapshotContentHash: ctx.sourceSnapshotContentHash,
    config: ctx.providerConfig,
    enableAutomaticDiscovery: ctx.enableAutomaticDiscovery,
  });
  // Discovery is read-only — never persist from discover.
  const payload = {
    command: 'intelligence discover',
    projectId: ctx.projectId,
    intelligenceConfigPath: ctx.intelligenceConfigPath ?? null,
    enableAutomaticDiscovery: ctx.enableAutomaticDiscovery,
    analysisCompleted: false as const,
    candidateCount: status.candidates.length,
    candidates: status.candidates.map((c) => ({
      id: c.id,
      providerId: c.providerId,
      relativePath: c.relativePath,
      origin: c.origin,
      detectionConfidence: c.detectionConfidence,
      validated: c.validated,
    })),
    providers: status.providers.map((p) => ({
      providerId: p.providerId,
      lifecycleState: p.lifecycleState,
      configurationStatus: p.configurationStatus,
      existingArtifactPresence: p.existingArtifactPresence,
      snapshotAvailability: p.snapshotAvailability,
      passiveImportSupport: p.passiveImportSupport,
    })),
    plan: {
      requiredPassiveImports: status.plan.requiredPassiveImports,
      requiredCorrelationRecomputation: status.plan.requiredCorrelationRecomputation,
      blockedOperations: status.plan.blockedOperations,
      items: status.plan.items.map((i) => ({
        providerId: i.providerId,
        action: i.action,
        reason: i.reason,
        blocking: i.blocking,
      })),
      executed: false as const,
    },
    notes: [
      'Discovery never imports artifacts or executes scanners/cds/$metadata.',
      'Configure explicit paths or pass --artifact flags before import/refresh.',
    ],
  };
  if (options.format === 'json') {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(renderDiscoverConsole(payload));
  }
  return status.plan.blockedOperations.length > 0 ? 1 : 0;
}

export function runIntelligenceStatus(options: IntelligenceCommandOptions): number {
  const ctx = resolveContext(options);
  const lifecycle = loadProviderLifecycleStatus(ctx.projectRoot, {
    expectedProjectId: ctx.projectId,
  });
  const sarif = loadSarifImportSnapshot(ctx.projectRoot, {
    expectedProjectId: ctx.projectId,
  });
  const csn = loadCsnImportSnapshot(ctx.projectRoot, {
    expectedProjectId: ctx.projectId,
  });
  const odata = loadODataArtifactInventory(ctx.projectRoot, {
    expectedProjectId: ctx.projectId,
  });
  const corr = loadCorrelationSnapshot(ctx.projectRoot, {
    expectedProjectId: ctx.projectId,
  });
  const sapDocs = loadSapCapDocsImportSnapshot(ctx.projectRoot, {
    expectedProjectId: ctx.projectId,
  });
  const handlers = loadCapHandlerSnapshot(ctx.projectRoot, {
    expectedProjectId: ctx.projectId,
  });
  const handlerFreshness = handlers.snapshot
    ? assessCapHandlerFreshness(ctx.projectRoot, handlers.snapshot)
    : undefined;

  const payload = {
    command: 'intelligence status',
    projectId: ctx.projectId,
    analysisCompleted: false as const,
    providers: {
      lifecycle: {
        availability: lifecycle.availability,
        reason: lifecycle.reason ?? null,
      },
      sarif: {
        availability: sarif.availability,
        freshness: sarif.snapshot?.freshness ?? null,
        findingCount: sarif.snapshot?.findings.length ?? 0,
        reason: sarif.reason ?? null,
      },
      'sap-csn': {
        availability: csn.availability,
        freshness: csn.snapshot?.freshness ?? null,
        definitionCount: csn.snapshot?.definitions.length ?? 0,
        reason: csn.reason ?? null,
      },
      'sap-odata': {
        availability: odata.availability,
        artifactCount: odata.snapshots.length,
        aggregateFreshness: odata.inventory?.aggregateFreshness ?? null,
        aggregateCompleteness: odata.inventory?.aggregateCompleteness ?? null,
        entries:
          odata.inventory?.entries.map((e) => ({
            artifactId: e.artifactId,
            relativePath: e.relativePath,
            state: e.state,
            freshness: e.freshness,
            definitionCount: e.definitionCount,
          })) ?? [],
        reason: odata.reason ?? null,
      },
      correlation: {
        availability: corr.availability,
        freshness: corr.snapshot?.freshness ?? null,
        completeness: corr.snapshot?.completeness ?? null,
        correlationCount: corr.snapshot?.correlations.length ?? 0,
        reason: corr.reason ?? null,
      },
      'sap-cap-docs': {
        availability: sapDocs.availability,
        freshness: sapDocs.snapshot?.freshness ?? null,
        projectionCount: sapDocs.snapshot?.projections.length ?? 0,
        reason: sapDocs.reason ?? null,
      },
      'sap-cap-handlers': {
        availability: handlers.availability,
        freshness: handlerFreshness?.freshness ?? null,
        staleRegistrationCount: handlerFreshness?.staleRegistrationIds.length ?? 0,
        staleReasons: handlerFreshness?.reasons ?? [],
        registrationCount: handlers.snapshot?.counts.registrations ?? 0,
        byResolution: handlers.snapshot?.counts.byResolution ?? null,
        reason: handlers.reason ?? null,
      },
    },
    recovery: [
      'fssync intelligence discover --project <dir>',
      'fssync intelligence import --provider <id> --artifact <path>',
      'fssync intelligence refresh --project <dir>',
      'fssync intelligence correlate --project <dir>',
      'fssync intelligence handlers --project <dir>',
      'node tools/providers/sap-cap-mcp/provision.mjs',
      'fssync intelligence acquire-sap-docs --authorize-snapshot --sap-mcp-dir <dir> --queries <file>',
    ],
    notes: [
      'Passive imported-tool-claim evidence only — not runtime-verified.',
      'Status never refreshes providers or recomputes correlation.',
      'External SAP CAP docs require explicit SNAPSHOT acquisition; context never starts the provider.',
    ],
  };

  if (options.format === 'json') {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(renderIntelligenceStatusConsole(payload));
  }

  const blocking = [sarif, csn, corr, handlers].some(
    (x) => x.availability === 'CORRUPT' || x.availability === 'INCOMPATIBLE',
  ) || odata.availability === 'CORRUPT' || odata.availability === 'INCOMPATIBLE';
  return blocking ? 1 : 0;
}

export function runIntelligenceImport(options: IntelligenceCommandOptions): number {
  const ctx = resolveContext(options);
  const provider = parseProviderId(options.provider);
  const artifacts = (options.artifacts ?? []).map(toPosix);
  if (artifacts.length === 0) {
    throw new Error(
      'intelligence import requires at least one --artifact <project-relative-path>.',
    );
  }
  if (provider !== 'sap-odata' && artifacts.length !== 1) {
    throw new Error(
      `${provider} import accepts exactly one --artifact path (received ${artifacts.length}).`,
    );
  }

  const nowIso = new Date().toISOString();
  const imported: Record<string, unknown> = {
    provider,
    artifacts,
  };

  if (provider === 'sarif') {
    const snap = importSarifArtifact({
      projectRoot: ctx.projectRoot,
      projectId: ctx.projectId,
      artifactPaths: [artifacts[0]!],
      sourceSnapshotId: ctx.sourceSnapshotId,
      sourceSnapshotContentHash: ctx.sourceSnapshotContentHash,
    });
    persistSarifImportSnapshot(ctx.projectRoot, snap);
    imported.completeness = snap.completeness;
    imported.cacheKey = snap.cacheKey;
    imported.findingCount = snap.findings.length;
    if (snap.completeness === 'failed') {
      writeImportResult(options, imported, 'failed');
      return 1;
    }
  } else if (provider === 'sap-csn') {
    const snap = importCsnArtifact({
      projectRoot: ctx.projectRoot,
      projectId: ctx.projectId,
      artifactPath: artifacts[0]!,
      sourceSnapshotId: ctx.sourceSnapshotId,
      sourceSnapshotContentHash: ctx.sourceSnapshotContentHash,
      nowIso,
    });
    persistCsnImportSnapshot(ctx.projectRoot, snap);
    imported.completeness = snap.completeness;
    imported.cacheKey = snap.cacheKey;
    imported.definitionCount = snap.definitions.length;
    if (snap.completeness === 'failed') {
      writeImportResult(options, imported, 'failed');
      return 1;
    }
  } else {
    const result = importODataArtifacts({
      projectRoot: ctx.projectRoot,
      projectId: ctx.projectId,
      artifactPaths: artifacts,
      sourceSnapshotId: ctx.sourceSnapshotId,
      sourceSnapshotContentHash: ctx.sourceSnapshotContentHash,
      nowIso,
      replaceInventorySelection: false,
    });
    imported.importedCount = result.imported.length;
    imported.failedPaths = result.failedPaths;
    imported.reusedPaths = result.reusedPaths;
    imported.inventoryCacheKey = result.inventory.inventoryCacheKey;
    imported.artifactCount = result.inventory.entries.filter(
      (e: { state: string }) => e.state === 'current',
    ).length;
    if (result.failedPaths.length > 0) {
      // Preserve successful/previous-valid artifacts, but fail the requested import.
      writeImportResult(
        options,
        imported,
        result.imported.length === 0 ? 'failed' : 'ok',
      );
      return 1;
    }
  }

  let correlation: Record<string, unknown> | undefined;
  if (options.correlate === true) {
    // Intrinsic provider freshness only — do not pass the CLI fingerprint as
    // expectedSourceSnapshotContentHash (same A21 rationale as correlate/refresh).
    const corr = correlateProviders({
      projectRoot: ctx.projectRoot,
      projectId: ctx.projectId,
      loadPersistedProviders: true,
      nowIso,
    });
    persistCorrelationSnapshot(ctx.projectRoot, corr);
    correlation = {
      correlationCount: corr.correlations.length,
      completeness: corr.completeness,
      freshness: corr.freshness,
      cacheKey: corr.cacheKey,
    };
  }

  writeImportResult(options, { ...imported, correlation: correlation ?? null }, 'ok');
  return 0;
}

function writeImportResult(
  options: IntelligenceCommandOptions,
  imported: Record<string, unknown>,
  status: 'ok' | 'failed',
): void {
  const payload = {
    command: 'intelligence import',
    status,
    analysisCompleted: false as const,
    runtimeProven: false as const,
    imported,
    notes: [
      'Imported artifacts are imported-tool-claim evidence only.',
      'Import never executes scanners, cds, or live $metadata fetches.',
    ],
  };
  if (options.format === 'json') {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(renderImportConsole(payload));
  }
}

export function runIntelligenceRefresh(options: IntelligenceCommandOptions): number {
  const ctx = resolveContext(options);
  const providerFilter = parseProviderFilter(options.providers);
  const selectedArtifacts = {
    ...(options.sarif && options.sarif.length > 0 ? { sarif: options.sarif.map(toPosix) } : {}),
    ...(options.csn ? { 'sap-csn': toPosix(options.csn) } : {}),
    ...(options.odata && options.odata.length > 0
      ? { 'sap-odata': options.odata.map(toPosix) }
      : {}),
  };
  const forceReimport =
    options.force === true
      ? providerFilter ?? (['sarif', 'sap-csn', 'sap-odata'] as LifecycleProviderId[])
      : providerFilter;

  const result = refreshIncrementalIntelligence({
    projectRoot: ctx.projectRoot,
    projectId: ctx.projectId,
    sourceSnapshotId: ctx.sourceSnapshotId,
    sourceSnapshotContentHash: ctx.sourceSnapshotContentHash,
    config: ctx.providerConfig,
    enableAutomaticDiscovery: ctx.enableAutomaticDiscovery,
    selectedArtifacts:
      Object.keys(selectedArtifacts).length > 0 ? selectedArtifacts : undefined,
    dryRun: options.dryRun === true,
    forceReimport,
    forceRecorrelate: options.correlate === true,
    skipCorrelation: options.skipCorrelation === true,
  });

  if (options.dryRun !== true) {
    persistProviderLifecycleStatus(
      ctx.projectRoot,
      result.postLifecycle ?? result.preLifecycle,
    );
  }

  const projection = projectIncrementalRefresh(result);
  const report = formatIncrementalRefreshReport(result);
  const payload = {
    command: 'intelligence refresh',
    dryRun: result.dryRun,
    projectId: result.projectId,
    generationConsistency: result.generationConsistency,
    analysisCompleted: false as const,
    analyzerIncrementalClaim: false as const,
    invocations: { ...result.invocations },
    actions: result.actions.map((a) => ({
      providerId: a.providerId,
      action: a.action,
      status: a.status,
      reason: a.reason,
      artifactPath: a.artifactPath ?? null,
    })),
    plan: {
      requiredPassiveImports: result.plan.requiredPassiveImports,
      requiredCorrelationRecomputation: result.plan.requiredCorrelationRecomputation,
      blockedOperations: result.plan.blockedOperations,
      executed: false as const,
    },
    blockedWork: result.blockedWork,
    skippedWork: result.skippedWork,
    projection,
    report,
  };

  if (options.format === 'json') {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(
      renderRefreshConsole({
        dryRun: payload.dryRun,
        projectId: payload.projectId,
        generationConsistency: payload.generationConsistency,
        invocations: payload.invocations,
        actions: payload.actions,
        blockedWork: payload.blockedWork,
        report: payload.report,
      }),
    );
  }

  if (result.blockedWork.length > 0 && result.generationConsistency === 'failed') return 2;
  if (result.blockedWork.length > 0 || result.generationConsistency === 'incomplete') return 1;
  return 0;
}

export function runIntelligenceCorrelate(options: IntelligenceCommandOptions): number {
  const ctx = resolveContext(options);
  // Correlate against intrinsic snapshot freshness (content vs working tree).
  // Do not pass the CLI artifact-path fingerprint as expectedSourceSnapshotContentHash:
  // after selective refresh, reused providers retain their prior generation hash while the
  // fingerprint changes with mutated siblings — that mismatch falsely marks current
  // evidence AVAILABLE_STALE and leaves correlation freshness stale.
  const corr = correlateProviders({
    projectRoot: ctx.projectRoot,
    projectId: ctx.projectId,
    loadPersistedProviders: true,
  });
  persistCorrelationSnapshot(ctx.projectRoot, corr);
  const payload = {
    command: 'intelligence correlate',
    projectId: ctx.projectId,
    correlationCount: corr.correlations.length,
    statistics: corr.statistics,
    completeness: corr.completeness,
    freshness: corr.freshness,
    cacheKey: corr.cacheKey,
    analysisCompleted: false as const,
    notes: [
      'Correlation proposals remain unverified and never mutate the dependency graph.',
      'Exact short-name-only matches are never emitted for CSN↔OData.',
    ],
  };
  if (options.format === 'json') {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(
      renderCorrelateConsole({
        projectId: payload.projectId,
        correlationCount: payload.correlationCount,
        statistics: { ...payload.statistics },
        completeness: payload.completeness,
        freshness: payload.freshness,
        notes: payload.notes,
      }),
    );
  }
  return corr.completeness === 'failed' ? 1 : 0;
}

const DEFAULT_SAP_DOCS_QUERIES = [
  { queryId: 'aspects', query: 'CDS aspects mixins reusable fields Node.js' },
  { queryId: 'projections', query: 'service projections entity projection Node.js' },
  { queryId: 'bound-actions', query: 'bound actions unbound actions service Node.js' },
  { queryId: 'event-handlers', query: 'event handlers srv.on before after Node.js' },
  { queryId: 'cql-cqn', query: 'CQL CQN SELECT WHERE deep queries Node.js' },
  { queryId: 'instance-auth', query: 'instance-based authorization @restrict where Node.js' },
  { queryId: 'transactions', query: 'transactions cds.tx atomicity Node.js' },
  { queryId: 'draft', query: 'draft-enabled entities Fiori draft Node.js' },
  { queryId: 'remote-services', query: 'remote services destinations external services Node.js' },
  { queryId: 'business-events', query: 'business events messaging emit Node.js' },
] as const;

export async function runIntelligenceAcquireSapDocs(
  options: IntelligenceCommandOptions,
): Promise<number> {
  if (options.authorizeSnapshot !== true) {
    console.error(
      'acquire-sap-docs requires --authorize-snapshot (explicit SNAPSHOT authorization).',
    );
    return 2;
  }
  const ctx = resolveContext(options);
  const sapMcpDir = path.resolve(
    options.sapMcpDir ??
      path.join(ctx.projectRoot, '.local/providers/sap-cap-mcp'),
  );
  const cdsMcp = path.join(sapMcpDir, 'node_modules/@cap-js/mcp-server/index.js');
  if (!fs.existsSync(cdsMcp)) {
    console.error(sapCapDocsNotProvisionedMessage(cdsMcp));
    return 2;
  }

  let queries: { queryId: string; query: string; maxResults?: number }[] = [
    ...DEFAULT_SAP_DOCS_QUERIES,
  ];
  if (options.queriesFile) {
    const abs = path.resolve(ctx.projectRoot, options.queriesFile);
    const parsed = JSON.parse(fs.readFileSync(abs, 'utf8')) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      console.error('queries file must be a non-empty JSON array');
      return 2;
    }
    queries = parsed as { queryId: string; query: string; maxResults?: number }[];
  }

  const envExtras: Record<string, string> = {
    CDS_MCP_GENERIC_EMBEDDINGS: 'true',
  };
  if (options.offline) envExtras.CDS_MCP_OFFLINE = 'true';

  const result = await acquireSapCapDocsSnapshot({
    authz: {
      mode: 'SNAPSHOT',
      projectId: ctx.projectId,
      projectRoot: ctx.projectRoot,
      providerIds: [SAP_CAP_DOCS_PROVIDER_ID],
      toolNames: ['search_docs'],
      callerId: 'fssync-cli-intelligence-acquire-sap-docs',
      authorizedAt: new Date().toISOString(),
    },
    launch: {
      transport: 'stdio',
      command: process.execPath,
      args: [cdsMcp],
      cwd: sapMcpDir,
      env: buildIsolatedProviderEnv(envExtras),
    },
    queries,
    providerPackage: '@cap-js/mcp-server@0.1.0',
    onnxOverride: '1.31.1',
  });

  const payload = {
    command: 'intelligence acquire-sap-docs',
    ok: result.ok,
    projectId: ctx.projectId,
    persistedPath: result.persistedPath ?? null,
    projectionCount: result.snapshot?.projections.length ?? 0,
    queryCount: result.snapshot?.queries.length ?? 0,
    diagnostics: result.diagnostics,
    errorCode: result.errorCode ?? null,
    errorMessage: result.errorMessage ?? null,
    notes: [
      'SNAPSHOT acquisition only — LIVE_OPT_IN remains unimplemented.',
      sapCapDocsLiveRejectedMessage(),
      'search_model was not invoked.',
      'Ordinary get_task_context reads persisted evidence only.',
    ],
  };

  if (options.format === 'json') {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(
      [
        `acquire-sap-docs: ${result.ok ? 'OK' : 'FAILED'}`,
        `projectId=${ctx.projectId}`,
        result.persistedPath ? `persisted=${result.persistedPath}` : null,
        `projections=${payload.projectionCount} queries=${payload.queryCount}`,
        result.errorMessage ? `error=${result.errorMessage}` : null,
        ...payload.notes.map((n) => `- ${n}`),
      ]
        .filter(Boolean)
        .join('\n') + '\n',
    );
  }
  return result.ok ? 0 : 1;
}

/**
 * Static CAP handler import over persisted CSN/OData snapshots. Parses handler source
 * as text (AST only); never requires, imports, or runs handler code or `cds`.
 */
export function runIntelligenceHandlers(options: IntelligenceCommandOptions): number {
  const ctx = resolveContext(options);
  const snap = importCapHandlers({
    projectRoot: ctx.projectRoot,
    projectId: ctx.projectId,
    sourceSnapshotId: ctx.sourceSnapshotId,
    nowIso: new Date().toISOString(),
  });
  if (options.dryRun !== true) persistCapHandlerSnapshot(ctx.projectRoot, snap);
  const payload = {
    command: 'intelligence handlers',
    dryRun: options.dryRun === true,
    projectId: ctx.projectId,
    analysisCompleted: false as const,
    runtimeProven: false as const,
    claimClass: snap.claimClass,
    completeness: snap.completeness,
    modelBasis: snap.modelBasis,
    counts: snap.counts,
    services: snap.services.map((s) => ({
      service: s.service,
      resolution: s.resolution,
      authority: s.authority ?? null,
      implFile: s.implFile ?? null,
      reason: s.reason,
    })),
    diagnostics: snap.diagnostics.map((d) => ({ code: d.code, severity: d.severity, detail: d.detail ?? null })),
    cacheKey: snap.cacheKey,
    notes: [
      'Static source observation correlated with imported CSN/OData claims; never runtime proof.',
      'Handler code is parsed, never required, imported, or executed; cds is never invoked.',
      'Import CSN first (fssync intelligence import --provider sap-csn) so registrations can bind to services.',
    ],
  };
  if (options.format === 'json') {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(renderHandlersConsole(payload));
  }
  return 0;
}

export function runIntelligenceCommand(
  subcommand: string,
  options: IntelligenceCommandOptions,
): number | Promise<number> {
  switch (subcommand) {
    case 'handlers':
      return runIntelligenceHandlers(options);
    case 'discover':
      return runIntelligenceDiscover(options);
    case 'status':
      return runIntelligenceStatus(options);
    case 'import':
      return runIntelligenceImport(options);
    case 'refresh':
      return runIntelligenceRefresh(options);
    case 'correlate':
      return runIntelligenceCorrelate(options);
    case 'acquire-sap-docs':
      return runIntelligenceAcquireSapDocs(options);
    default:
      throw new Error(
        `Unknown intelligence subcommand "${subcommand}". Expected discover, status, import, refresh, correlate, handlers, or acquire-sap-docs.`,
      );
  }
}
