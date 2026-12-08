import { DEFAULT_IMPORT_LIMITS } from './limits.js';
import { truncateForProjection } from './redact-intel.js';
import type {
  NormalizedSeverity,
  SarifImportSnapshot,
  SarifProjection,
} from './types.js';

export function projectSarifFindings(
  snapshot: SarifImportSnapshot,
  options?: {
    readonly maxFindings?: number;
    readonly maxMessageLength?: number;
  },
): SarifProjection {
  const maxFindings = options?.maxFindings ?? 100;
  const maxMessageLength =
    options?.maxMessageLength ?? DEFAULT_IMPORT_LIMITS.maxMessageProjectionLength;

  const countsBySeverity: Record<NormalizedSeverity, number> = {
    error: 0,
    warning: 0,
    note: 0,
    none: 0,
    unknown: 0,
  };

  let suppressedCount = 0;
  let resolvedLocationCount = 0;
  let unresolvedLocationCount = 0;

  for (const finding of snapshot.findings) {
    countsBySeverity[finding.normalizedSeverity] += 1;
    if (finding.suppressions.length > 0) suppressedCount += 1;
    for (const loc of finding.locations) {
      if (loc.resolution === 'resolved') resolvedLocationCount += 1;
      else unresolvedLocationCount += 1;
    }
  }

  const notes: string[] = [];
  const resultsAbsent = snapshot.diagnostics.some((d) => d.code === 'RESULTS_ABSENT');
  if (snapshot.completeness === 'failed') {
    notes.push('Import failed — do not treat empty findings as a clean bill of health.');
  } else if (snapshot.completeness === 'partial') {
    notes.push('Import partial — omissions and diagnostics apply.');
  }
  if (snapshot.findings.length === 0) {
    if (resultsAbsent) {
      notes.push('Zero findings with RESULTS_ABSENT — missing evidence, not “no problems”.');
    } else if (snapshot.completeness === 'complete') {
      notes.push('Zero findings in a valid imported report (producer-reported).');
    }
  }
  if (snapshot.freshness === 'unknown') {
    notes.push('Freshness unknown — report not proven to match the working tree.');
  }
  if (snapshot.freshness === 'stale') {
    notes.push('Freshness stale relative to inventory content hash.');
  }

  const findings = snapshot.findings.slice(0, maxFindings).map((f) => {
    const primaryCorr = f.correlations[0];
    return {
      findingId: f.id,
      logicalId: f.logicalId,
      toolKey: f.toolKey,
      ruleId: f.ruleId,
      producerSeverity: f.producerSeverity,
      normalizedSeverity: f.normalizedSeverity,
      resultKind: f.resultKind,
      message: truncateForProjection(f.message, maxMessageLength),
      suppressed: f.suppressions.length > 0,
      file: f.primaryLocation?.resolvedPath,
      span: f.primaryLocation?.span,
      correlationOutcome: primaryCorr?.outcome ?? 'unresolved',
      freshness: f.freshness,
      untrustedSourceData: true as const,
    };
  });

  if (snapshot.findings.length > maxFindings) {
    notes.push(`Projection truncated to ${maxFindings} findings.`);
  }

  return {
    schemaVersion: snapshot.schemaVersion,
    providerId: snapshot.providerId,
    completeness: snapshot.completeness,
    freshness: snapshot.freshness,
    countsBySeverity,
    findingCount: snapshot.findings.length,
    suppressedCount,
    resolvedLocationCount,
    unresolvedLocationCount,
    diagnosticCount: snapshot.diagnostics.length,
    findings,
    diagnostics: snapshot.diagnostics,
    notes,
  };
}

export function formatSarifProjectionReport(projection: SarifProjection): string {
  const lines: string[] = [];
  lines.push(`SARIF import projection (${projection.providerId})`);
  lines.push(`completeness=${projection.completeness} freshness=${projection.freshness}`);
  lines.push(
    `findings=${projection.findingCount} suppressed=${projection.suppressedCount} diagnostics=${projection.diagnosticCount}`,
  );
  lines.push(
    `severity: error=${projection.countsBySeverity.error} warning=${projection.countsBySeverity.warning} note=${projection.countsBySeverity.note} none=${projection.countsBySeverity.none} unknown=${projection.countsBySeverity.unknown}`,
  );
  lines.push(
    `locations: resolved=${projection.resolvedLocationCount} unresolved=${projection.unresolvedLocationCount}`,
  );
  for (const note of projection.notes) {
    lines.push(`note: ${note}`);
  }
  for (const f of projection.findings) {
    lines.push(
      `- [${f.normalizedSeverity}/${f.resultKind}] ${f.ruleId} ${f.file ?? '(no file)'} corr=${f.correlationOutcome}${f.suppressed ? ' suppressed' : ''}: ${f.message}`,
    );
  }
  return `${lines.join('\n')}\n`;
}
