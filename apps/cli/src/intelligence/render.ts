export function renderDiscoverConsole(payload: {
  readonly projectId: string;
  readonly enableAutomaticDiscovery: boolean;
  readonly candidateCount: number;
  readonly candidates: readonly {
    readonly providerId: string;
    readonly relativePath: string;
    readonly origin: string;
    readonly detectionConfidence: string;
  }[];
  readonly providers: readonly {
    readonly providerId: string;
    readonly lifecycleState: string;
    readonly configurationStatus: string;
    readonly snapshotAvailability: string;
  }[];
  readonly plan: {
    readonly requiredPassiveImports: readonly string[];
    readonly requiredCorrelationRecomputation: boolean;
    readonly blockedOperations: readonly string[];
    readonly items: readonly { readonly providerId: string; readonly action: string; readonly reason: string }[];
  };
  readonly notes: readonly string[];
}): string {
  const lines: string[] = [
    'FullStack Sync AI — Intelligence Discovery (passive)',
    `Project id: ${payload.projectId}`,
    `Automatic discovery: ${payload.enableAutomaticDiscovery ? 'enabled' : 'disabled'}`,
    `Candidates: ${payload.candidateCount}`,
    '',
    'Providers:',
  ];
  for (const p of payload.providers) {
    lines.push(
      `  - ${p.providerId}: state=${p.lifecycleState} config=${p.configurationStatus} snapshot=${p.snapshotAvailability}`,
    );
  }
  lines.push('', 'Candidates:');
  if (payload.candidates.length === 0) {
    lines.push('  (none)');
  } else {
    for (const c of payload.candidates) {
      lines.push(
        `  - [${c.providerId}] ${c.relativePath} (${c.origin}, ${c.detectionConfidence})`,
      );
    }
  }
  lines.push('', 'Plan (non-executing):');
  for (const item of payload.plan.items) {
    lines.push(`  - ${item.providerId}: ${item.action} — ${item.reason}`);
  }
  if (payload.plan.blockedOperations.length > 0) {
    lines.push(`Blocked: ${payload.plan.blockedOperations.join(', ')}`);
  }
  lines.push(`Required imports: ${payload.plan.requiredPassiveImports.join(', ') || '(none)'}`);
  lines.push(
    `Correlation recompute required: ${payload.plan.requiredCorrelationRecomputation}`,
  );
  lines.push('', ...payload.notes.map((n) => `Note: ${n}`), '');
  return lines.join('\n');
}

export function renderIntelligenceStatusConsole(payload: {
  readonly projectId: string;
  readonly providers: Record<string, Record<string, unknown>>;
  readonly recovery: readonly string[];
  readonly notes: readonly string[];
}): string {
  const lines: string[] = [
    'FullStack Sync AI — Intelligence Status (passive)',
    `Project id: ${payload.projectId}`,
    '',
  ];
  for (const [id, info] of Object.entries(payload.providers)) {
    lines.push(`[${id}] availability=${String(info.availability ?? 'unknown')}`);
    for (const [k, v] of Object.entries(info)) {
      if (k === 'availability' || k === 'entries' || k === 'reason') continue;
      if (v === null || v === undefined) continue;
      lines.push(`  ${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`);
    }
    if (typeof info.reason === 'string' && info.reason.length > 0) {
      lines.push(`  reason: ${info.reason}`);
    }
    if (Array.isArray(info.entries) && info.entries.length > 0) {
      lines.push('  artifacts:');
      for (const entry of info.entries as Array<Record<string, unknown>>) {
        lines.push(
          `    - ${String(entry.relativePath)} state=${String(entry.state)} defs=${String(entry.definitionCount)}`,
        );
      }
    }
    lines.push('');
  }
  lines.push('Recovery:');
  for (const r of payload.recovery) lines.push(`  ${r}`);
  lines.push('', ...payload.notes.map((n) => `Note: ${n}`), '');
  return lines.join('\n');
}

export function renderImportConsole(payload: {
  readonly status: string;
  readonly imported: Record<string, unknown>;
  readonly notes: readonly string[];
}): string {
  const lines: string[] = [
    `FullStack Sync AI — Intelligence Import (${payload.status})`,
    `Provider: ${String(payload.imported.provider)}`,
    `Artifacts: ${JSON.stringify(payload.imported.artifacts)}`,
  ];
  for (const [k, v] of Object.entries(payload.imported)) {
    if (k === 'provider' || k === 'artifacts' || k === 'correlation') continue;
    lines.push(`  ${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`);
  }
  if (payload.imported.correlation) {
    lines.push(`Correlation: ${JSON.stringify(payload.imported.correlation)}`);
  }
  lines.push('', ...payload.notes.map((n) => `Note: ${n}`), '');
  return lines.join('\n');
}

export function renderRefreshConsole(payload: {
  readonly dryRun: boolean;
  readonly projectId: string;
  readonly generationConsistency: string;
  readonly invocations: Record<string, number>;
  readonly actions: readonly {
    readonly providerId: string;
    readonly action: string;
    readonly status: string;
    readonly reason: string;
  }[];
  readonly blockedWork: readonly string[];
  readonly report: string;
  readonly notes?: readonly string[];
}): string {
  const lines: string[] = [
    `FullStack Sync AI — Intelligence Refresh (${payload.dryRun ? 'dry-run' : 'execute'})`,
    `Project id: ${payload.projectId}`,
    `Generation consistency: ${payload.generationConsistency}`,
    `Invocations: sarif=${payload.invocations.sarifImports} csn=${payload.invocations.csnImports} odata=${payload.invocations.odataImports} correlation=${payload.invocations.correlationRuns}`,
    '',
    'Actions:',
  ];
  for (const a of payload.actions) {
    lines.push(`  - ${a.providerId}: ${a.action}/${a.status} — ${a.reason}`);
  }
  if (payload.blockedWork.length > 0) {
    lines.push(`Blocked work: ${payload.blockedWork.join(', ')}`);
  }
  lines.push('', payload.report.trimEnd(), '');
  lines.push(
    'Note: refresh never executes scanners, cds, or live $metadata.',
    'Note: analysisCompleted remains false.',
    '',
  );
  return lines.join('\n');
}

export function renderHandlersConsole(payload: {
  readonly dryRun: boolean;
  readonly projectId: string;
  readonly completeness: string;
  readonly modelBasis: { readonly csnAvailable: boolean; readonly odataAvailable: boolean };
  readonly counts: {
    readonly files: number;
    readonly scopes: number;
    readonly registrations: number;
    readonly bindings: number;
    readonly byResolution: Readonly<Record<string, number>>;
  };
  readonly services: readonly {
    readonly service: string;
    readonly resolution: string;
    readonly authority: string | null;
    readonly implFile: string | null;
    readonly reason: string;
  }[];
  readonly notes: readonly string[];
}): string {
  const r = payload.counts.byResolution;
  const lines: string[] = [
    `FullStack Sync AI — CAP Handlers (${payload.dryRun ? 'dry-run' : 'persisted'})`,
    `Project id: ${payload.projectId}`,
    `Completeness: ${payload.completeness}`,
    `Model basis: csn=${payload.modelBasis.csnAvailable} odata=${payload.modelBasis.odataAvailable}`,
    `Files=${payload.counts.files} scopes=${payload.counts.scopes} registrations=${payload.counts.registrations} bindings=${payload.counts.bindings}`,
    `Bindings: exact=${r.exact ?? 0} wildcard=${r.wildcard ?? 0} inferred=${r.inferred ?? 0} ambiguous=${r.ambiguous ?? 0} unresolved=${r.unresolved ?? 0}`,
    '',
    'Services:',
  ];
  if (payload.services.length === 0) lines.push('  (none)');
  for (const s of payload.services) {
    lines.push(
      `  - ${s.service}: ${s.resolution}${s.authority ? ` via ${s.authority}` : ''}${s.implFile ? ` → ${s.implFile}` : ''} (${s.reason})`,
    );
  }
  lines.push('', ...payload.notes.map((n) => `Note: ${n}`), '');
  return lines.join('\n');
}

export function renderCorrelateConsole(payload: {
  readonly projectId: string;
  readonly correlationCount: number;
  readonly statistics: Record<string, unknown>;
  readonly completeness: string;
  readonly freshness: string;
  readonly notes: readonly string[];
}): string {
  const lines: string[] = [
    'FullStack Sync AI — Intelligence Correlate',
    `Project id: ${payload.projectId}`,
    `Correlations: ${payload.correlationCount}`,
    `Completeness: ${payload.completeness}`,
    `Freshness: ${payload.freshness}`,
    `Statistics: exact=${String(payload.statistics.exact)} inferred=${String(payload.statistics.inferred)} ambiguous=${String(payload.statistics.ambiguous)} unresolved=${String(payload.statistics.unresolved)}`,
    '',
    ...payload.notes.map((n) => `Note: ${n}`),
    '',
  ];
  return lines.join('\n');
}
