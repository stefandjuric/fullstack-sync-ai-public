import fs from 'node:fs';
import type { EvidenceReference } from '@fssync/docs';
import { mergeImportLimits, type ImportLimits } from '../limits.js';
import {
  cacheKey,
  configHash,
  evidenceId,
  findingLogicalId,
  findingOccurrenceId,
  messageHash,
  regionKey,
  runId as makeRunId,
  ruleKey,
  sha256OfFileBytes,
  toolKey as makeToolKey,
} from '../identity.js';
import { resolveContainedPath } from '../path-safety.js';
import { redactUntrustedMessage } from '../redact-intel.js';
import { assessProviderReadiness } from '../readiness.js';
import type {
  AnalysisCompleteness,
  ExternalAnalysisRun,
  FreshnessState,
  NormalizedFinding,
  ProducerSeverity,
  ProviderDiagnostic,
  ProviderInputArtifact,
  ResolvedSourceLocation,
  ResultKind,
  SarifImportRequest,
  SarifImportSnapshot,
  SarifRule,
  SarifTool,
  SourceSpan,
} from '../types.js';
import {
  INTELLIGENCE_SCHEMA_VERSION,
  SARIF_PROVIDER_ID,
  SARIF_PROVIDER_VERSION,
} from '../types.js';
import { correlateLocation } from './correlate.js';
import { buildUriBaseMap, resolveSarifUri } from './uri.js';

interface RawSarif {
  readonly $schema?: unknown;
  readonly version?: unknown;
  readonly runs?: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asArray(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

function clipString(value: unknown, limits: ImportLimits): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (value.length > limits.maxStringLength) {
    return `${value.slice(0, limits.maxStringLength)}…`;
  }
  return value;
}

function mapLevel(level: unknown): ProducerSeverity {
  if (level === 'error' || level === 'warning' || level === 'note' || level === 'none') {
    return level;
  }
  return 'unknown';
}

function mapKind(kind: unknown): ResultKind {
  switch (kind) {
    case 'fail':
    case 'pass':
    case 'review':
    case 'open':
    case 'notApplicable':
    case 'informational':
      return kind;
    default:
      return kind === undefined ? 'fail' : 'unknown';
  }
}

function parseRegion(region: unknown): SourceSpan | undefined {
  const r = asRecord(region);
  if (!r) return undefined;
  const startLine = typeof r.startLine === 'number' ? r.startLine : undefined;
  if (startLine === undefined || startLine < 1) return undefined;
  const startColumn = typeof r.startColumn === 'number' && r.startColumn >= 1 ? r.startColumn : 1;
  const endLine = typeof r.endLine === 'number' && r.endLine >= startLine ? r.endLine : startLine;
  const endColumn =
    typeof r.endColumn === 'number' && r.endColumn >= 1 ? r.endColumn : startColumn;
  return { startLine, startColumn, endLine, endColumn };
}

function stringMap(value: unknown, limits: ImportLimits): Record<string, string> {
  const rec = asRecord(value);
  if (!rec) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (typeof v === 'string') {
      out[k] = v.length > limits.maxStringLength ? `${v.slice(0, limits.maxStringLength)}…` : v;
    }
  }
  return out;
}

function jsonDepth(value: unknown, depth = 0, max = 64): number {
  if (depth > max) return depth;
  if (!value || typeof value !== 'object') return depth;
  let deepest = depth;
  const entries = Array.isArray(value) ? value : Object.values(value as object);
  for (const child of entries) {
    deepest = Math.max(deepest, jsonDepth(child, depth + 1, max));
    if (deepest > max) return deepest;
  }
  return deepest;
}

function computeFreshness(
  request: SarifImportRequest,
): FreshnessState {
  if (!request.sourceSnapshotContentHash) {
    return 'unknown';
  }
  const inventoryHash = request.inventory?.inventoryContentHash;
  if (!inventoryHash) {
    return 'unknown';
  }
  return inventoryHash === request.sourceSnapshotContentHash ? 'current' : 'stale';
}

/**
 * Passive SARIF 2.1.0 JSON importer.
 * Does not fetch remotes, execute scanners, or mutate the dependency graph.
 */
export function importSarifArtifact(request: SarifImportRequest): SarifImportSnapshot {
  const limits = mergeImportLimits(request.limits);
  const diagnostics: ProviderDiagnostic[] = [];
  const unsupportedConstructs = new Set<string>();
  const toolsByKey = new Map<string, SarifTool>();
  const rulesByKey = new Map<string, SarifRule>();
  const runs: ExternalAnalysisRun[] = [];
  const findings: NormalizedFinding[] = [];
  const artifactHashes: ProviderInputArtifact[] = [];
  const logicalSeen = new Set<string>();
  let omittedResultCount = 0;
  let completeness: AnalysisCompleteness = 'complete';
  const freshness = computeFreshness(request);

  const readiness = assessProviderReadiness(request);
  if (!readiness.providerConfigured) {
    return failedSnapshot(request, artifactHashes, diagnostics, freshness, [
      {
        code: 'NO_ARTIFACTS',
        severity: 'error',
        message: 'No SARIF artifact paths configured.',
        stage: 'plan',
      },
    ]);
  }

  if (freshness === 'stale') {
    diagnostics.push({
      code: 'STALE_SNAPSHOT',
      severity: 'warning',
      message:
        'sourceSnapshotContentHash does not match inventoryContentHash; freshness=stale.',
      stage: 'validate',
    });
    completeness = 'partial';
  } else if (freshness === 'unknown') {
    diagnostics.push({
      code: 'ANALYSIS_SOURCE_UNKNOWN',
      severity: 'info',
      message:
        'Missing source revision evidence; freshness remains unknown (not treated as current).',
      stage: 'validate',
    });
  }

  for (const artifactPath of request.artifactPaths) {
    const contained = resolveContainedPath(request.projectRoot, artifactPath);
    if (!contained) {
      diagnostics.push({
        code: 'ARTIFACT_PATH_REJECTED',
        severity: 'error',
        message: `Artifact path rejected (escape, symlink, missing, or remote): ${artifactPath}`,
        stage: 'collect',
      });
      completeness = 'failed';
      continue;
    }

    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(contained.absolute);
    } catch (error) {
      diagnostics.push({
        code: 'ARTIFACT_READ_FAILED',
        severity: 'error',
        message: `Cannot read artifact: ${contained.relativePosix}`,
        stage: 'collect',
        detail: error instanceof Error ? error.message : String(error),
      });
      completeness = 'failed';
      continue;
    }

    if (bytes.byteLength > limits.maxBytesPerFile) {
      diagnostics.push({
        code: 'ARTIFACT_TOO_LARGE',
        severity: 'error',
        message: `Artifact exceeds maxBytesPerFile (${limits.maxBytesPerFile}): ${contained.relativePosix}`,
        stage: 'validate',
      });
      completeness = 'failed';
      continue;
    }

    const sha = sha256OfFileBytes(bytes);
    artifactHashes.push({
      path: contained.relativePosix,
      sha256: sha,
      byteLength: bytes.byteLength,
    });

    let parsed: unknown;
    try {
      parsed = JSON.parse(bytes.toString('utf8')) as unknown;
    } catch (error) {
      diagnostics.push({
        code: 'INVALID_JSON',
        severity: 'error',
        message: `Invalid JSON in ${contained.relativePosix}`,
        stage: 'validate',
        detail: error instanceof Error ? error.message : String(error),
      });
      completeness = 'failed';
      continue;
    }

    if (jsonDepth(parsed, 0, limits.maxJsonDepth) > limits.maxJsonDepth) {
      diagnostics.push({
        code: 'JSON_TOO_DEEP',
        severity: 'error',
        message: `JSON nesting exceeds maxJsonDepth (${limits.maxJsonDepth})`,
        stage: 'validate',
      });
      completeness = 'failed';
      continue;
    }

    const root = asRecord(parsed) as RawSarif | null;
    if (!root) {
      diagnostics.push({
        code: 'SARIF_ROOT_INVALID',
        severity: 'error',
        message: 'SARIF root must be an object',
        stage: 'validate',
      });
      completeness = 'failed';
      continue;
    }

    if (root.version !== undefined && root.version !== '2.1.0') {
      diagnostics.push({
        code: 'SARIF_VERSION_UNSUPPORTED',
        severity: 'warning',
        message: `SARIF version ${String(root.version)} is not the supported 2.1.0 subset; attempting best-effort parse.`,
        stage: 'validate',
      });
      unsupportedConstructs.add(`version:${String(root.version)}`);
      completeness = completeness === 'failed' ? 'failed' : 'partial';
    }

    const runsRaw = asArray(root.runs);
    if (!runsRaw) {
      diagnostics.push({
        code: 'SARIF_RUNS_MISSING',
        severity: 'error',
        message: 'SARIF document missing runs array',
        stage: 'validate',
      });
      completeness = 'failed';
      continue;
    }

    if (runsRaw.length > limits.maxRuns) {
      diagnostics.push({
        code: 'TOO_MANY_RUNS',
        severity: 'error',
        message: `runs length ${runsRaw.length} exceeds maxRuns ${limits.maxRuns}`,
        stage: 'validate',
      });
      completeness = 'failed';
      continue;
    }

    for (let runIndex = 0; runIndex < runsRaw.length; runIndex += 1) {
      const runRec = asRecord(runsRaw[runIndex]);
      if (!runRec) {
        diagnostics.push({
          code: 'RUN_MALFORMED',
          severity: 'error',
          message: `Run ${runIndex} is not an object`,
          stage: 'normalize',
          runIndex,
        });
        completeness = 'partial';
        continue;
      }

      // Unsupported constructs we deliberately do not follow.
      if (runRec.externalPropertyFileReferences) {
        unsupportedConstructs.add('externalPropertyFileReferences');
        diagnostics.push({
          code: 'UNSUPPORTED_EXTERNAL_PROPERTY_FILES',
          severity: 'warning',
          message: 'externalPropertyFileReferences are not followed',
          stage: 'normalize',
          runIndex,
        });
        completeness = 'partial';
      }
      if (runRec.graph || runRec.graphs) {
        unsupportedConstructs.add('graphs');
      }

      const toolRec = asRecord(runRec.tool);
      const driver = asRecord(toolRec?.driver);
      if (!driver || typeof driver.name !== 'string' || driver.name.length === 0) {
        diagnostics.push({
          code: 'RUN_TOOL_MISSING',
          severity: 'error',
          message: `Run ${runIndex} missing tool.driver.name`,
          stage: 'normalize',
          runIndex,
        });
        completeness = 'partial';
        continue;
      }

      const tKey = makeToolKey({
        name: driver.name,
        version: typeof driver.version === 'string' ? driver.version : undefined,
        organization: typeof driver.organization === 'string' ? driver.organization : undefined,
      });
      if (!toolsByKey.has(tKey)) {
        toolsByKey.set(tKey, {
          toolKey: tKey,
          name: driver.name,
          version: typeof driver.version === 'string' ? driver.version : undefined,
          organization:
            typeof driver.organization === 'string' ? driver.organization : undefined,
          informationUri:
            typeof driver.informationUri === 'string' ? driver.informationUri : undefined,
        });
      }

      const driverRules = asArray(driver.rules) ?? [];
      for (const ruleUnknown of driverRules) {
        const ruleRec = asRecord(ruleUnknown);
        if (!ruleRec || typeof ruleRec.id !== 'string') continue;
        const rKey = ruleKey({ toolKey: tKey, ruleId: ruleRec.id });
        if (rulesByKey.has(rKey)) continue;
        const shortDescription = asRecord(ruleRec.shortDescription);
        const fullDescription = asRecord(ruleRec.fullDescription);
        rulesByKey.set(rKey, {
          ruleKey: rKey,
          toolKey: tKey,
          ruleId: ruleRec.id,
          name: clipString(ruleRec.name, limits),
          shortDescription: clipString(shortDescription?.text, limits),
          fullDescription: clipString(fullDescription?.text, limits),
          helpUri: clipString(ruleRec.helpUri, limits),
          defaultLevel: mapLevel(ruleRec.defaultConfiguration
            ? asRecord(ruleRec.defaultConfiguration)?.level
            : undefined),
        });
      }

      const originalUriBaseIds = asRecord(runRec.originalUriBaseIds) as
        | Record<string, string>
        | undefined;
      // SARIF stores originalUriBaseIds as objects with uri property — normalize.
      const baseIdUris: Record<string, string> = {};
      if (originalUriBaseIds) {
        for (const [id, val] of Object.entries(originalUriBaseIds)) {
          if (typeof val === 'string') {
            baseIdUris[id] = val;
          } else {
            const obj = asRecord(val);
            if (obj && typeof obj.uri === 'string') {
              baseIdUris[id] = obj.uri;
            }
          }
        }
      }
      const { map: uriBases, diagnostics: uriDiags } = buildUriBaseMap(
        request.projectRoot,
        request.uriBaseOverrides,
        Object.keys(baseIdUris).length ? baseIdUris : undefined,
        limits,
      );
      for (const d of uriDiags) {
        diagnostics.push({
          code: 'URI_BASE_ISSUE',
          severity: 'warning',
          message: d,
          stage: 'normalize',
          runIndex,
        });
        completeness = 'partial';
      }

      const artifactsArr = asArray(runRec.artifacts) ?? [];

      const resultsArr = asArray(runRec.results);
      const resultsPresent = resultsArr !== null;
      if (!resultsPresent) {
        diagnostics.push({
          code: 'RESULTS_ABSENT',
          severity: 'warning',
          message:
            'results array absent — not interpreted as proof that no problems exist (missing-evidence).',
          stage: 'normalize',
          runIndex,
        });
        completeness = 'partial';
      }

      const invocation = asArray(runRec.invocations)?.[0];
      const invRec = asRecord(invocation);
      const runIdentifier = makeRunId({
        artifactSha256: sha,
        runIndex,
        toolKey: tKey,
      });

      let runResultCount = 0;
      const runUnsupported: string[] = [];
      if (runRec.externalPropertyFileReferences) {
        runUnsupported.push('externalPropertyFileReferences');
      }

      if (resultsArr) {
        for (let resultIndex = 0; resultIndex < resultsArr.length; resultIndex += 1) {
          if (findings.length + omittedResultCount >= limits.maxResults) {
            omittedResultCount += resultsArr.length - resultIndex;
            diagnostics.push({
              code: 'RESULT_CAP_REACHED',
              severity: 'warning',
              message: `Truncated results at maxResults=${limits.maxResults}`,
              stage: 'normalize',
              runIndex,
            });
            completeness = 'partial';
            break;
          }

          const resultRec = asRecord(resultsArr[resultIndex]);
          if (!resultRec) {
            diagnostics.push({
              code: 'RESULT_MALFORMED',
              severity: 'warning',
              message: `Result ${resultIndex} in run ${runIndex} is not an object`,
              stage: 'normalize',
              runIndex,
            });
            completeness = 'partial';
            continue;
          }

          const ruleId =
            typeof resultRec.ruleId === 'string'
              ? resultRec.ruleId
              : typeof resultRec.ruleIndex === 'number' &&
                  typeof asRecord(driverRules[resultRec.ruleIndex])?.id === 'string'
                ? String(asRecord(driverRules[resultRec.ruleIndex])!.id)
                : `ruleIndex:${String(resultRec.ruleIndex ?? 'unknown')}`;

          if (typeof resultRec.ruleId !== 'string') {
            diagnostics.push({
              code: 'RULE_ID_FALLBACK',
              severity: 'info',
              message: `Result ${resultIndex} missing ruleId; using fallback identity`,
              stage: 'normalize',
              runIndex,
            });
          }

          const rKey = ruleKey({ toolKey: tKey, ruleId });
          if (!rulesByKey.has(rKey)) {
            rulesByKey.set(rKey, {
              ruleKey: rKey,
              toolKey: tKey,
              ruleId,
            });
          }

          const messageRec = asRecord(resultRec.message);
          const rawMessage =
            clipString(messageRec?.text, limits) ??
            clipString(messageRec?.markdown, limits) ??
            '';
          const { text: safeMessage, redacted } = redactUntrustedMessage(rawMessage, limits);

          const producerSeverity = mapLevel(resultRec.level);
          const resultKind = mapKind(resultRec.kind);
          // Informational / pass / notApplicable are preserved — never upgraded to confirmed defects.
          const fingerprints = stringMap(resultRec.fingerprints, limits);
          const partialFingerprints = stringMap(resultRec.partialFingerprints, limits);

          const locations = resolveLocations({
            projectRoot: request.projectRoot,
            resultRec,
            artifactsArr,
            uriBases,
            limits,
            diagnostics,
            runIndex,
            completenessRef: { value: completeness },
          });
          completeness = locations.completeness;

          const primaryLocation = locations.resolved[0];
          const msgHash = messageHash(safeMessage);
          const logicalId = findingLogicalId({
            toolKey: tKey,
            ruleId,
            fingerprints,
            partialFingerprints,
            primaryUri: primaryLocation?.resolvedPath ?? primaryLocation?.originalUri,
            regionKey: regionKey(primaryLocation?.span),
            messageHash: msgHash,
            artifactSha256: sha,
          });

          if (logicalSeen.has(logicalId)) {
            // Dedupe within import by logical id (scoped fingerprints / location).
            continue;
          }
          logicalSeen.add(logicalId);

          const occurrenceId = findingOccurrenceId({
            logicalId,
            runId: runIdentifier,
            resultIndex,
          });

          const suppressionsRaw = asArray(resultRec.suppressions) ?? [];
          const suppressions = suppressionsRaw
            .map((s) => asRecord(s))
            .filter((s): s is Record<string, unknown> => Boolean(s))
            .map((s) => ({
              status: clipString(s.status, limits),
              kind: clipString(s.kind, limits),
              justification: clipString(s.justification, limits),
            }));

          const correlations = locations.resolved.map((loc) =>
            correlateLocation(loc, request.inventory),
          );

          const evidence: EvidenceReference[] = [
            {
              id: evidenceId({
                kind: 'sarif-result',
                sourceSnapshotId: request.sourceSnapshotId,
                file: primaryLocation?.resolvedPath,
                findingLogicalId: logicalId,
              }),
              kind: 'file-span',
              directness: 'direct',
              confidence: 'medium',
              freshness:
                freshness === 'current'
                  ? 'current'
                  : freshness === 'stale'
                    ? 'stale'
                    : 'unknown',
              file: primaryLocation?.resolvedPath,
              span: primaryLocation?.span,
              sourceSnapshotId: request.sourceSnapshotId,
              note: `SARIF ${tKey} ${ruleId}`,
              untrustedSourceData: true,
              redactedExcerpt: safeMessage.slice(0, 200) || undefined,
              redacted: redacted || undefined,
              graphNodeId: correlations.find((c) => c.graphNodeIds?.[0])?.graphNodeIds?.[0],
            },
          ];

          findings.push({
            id: logicalId,
            occurrenceId,
            logicalId,
            runId: runIdentifier,
            toolKey: tKey,
            ruleId,
            ruleIndex: typeof resultRec.ruleIndex === 'number' ? resultRec.ruleIndex : undefined,
            producerSeverity,
            normalizedSeverity: producerSeverity,
            resultKind,
            message: safeMessage,
            messageRedacted: redacted,
            locations: locations.resolved,
            primaryLocation,
            fingerprints,
            partialFingerprints,
            suppressions,
            baselineState: clipString(resultRec.baselineState, limits),
            correlations,
            evidence,
            claimClass: 'imported-tool-claim',
            isConfirmedDefect: false,
            freshness,
          });
          runResultCount += 1;
        }
      }

      const executionSuccessful =
        typeof invRec?.executionSuccessful === 'boolean'
          ? invRec.executionSuccessful
          : undefined;

      runs.push({
        runId: runIdentifier,
        runIndex,
        toolKey: tKey,
        invocationComplete: executionSuccessful,
        executionSuccessful,
        resultsPresent,
        resultCount: runResultCount,
        unsupportedConstructs: runUnsupported,
      });
    }
  }

  if (artifactHashes.length === 0) {
    completeness = 'failed';
  } else if (completeness !== 'failed' && diagnostics.some((d) => d.severity === 'error')) {
    completeness = 'partial';
  }

  const cfgHash = configHash({
    uriBaseOverrides: request.uriBaseOverrides ?? {},
    limits,
  });
  const key = cacheKey({
    providerVersion: SARIF_PROVIDER_VERSION,
    schemaVersion: INTELLIGENCE_SCHEMA_VERSION,
    configHash: cfgHash,
    artifactHashes: artifactHashes.map((a) => a.sha256),
    sourceSnapshotHash: request.sourceSnapshotContentHash,
  });

  return {
    schemaVersion: INTELLIGENCE_SCHEMA_VERSION,
    providerId: SARIF_PROVIDER_ID,
    providerVersion: SARIF_PROVIDER_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    sourceSnapshotContentHash: request.sourceSnapshotContentHash,
    inventoryContentHash: request.inventory?.inventoryContentHash,
    artifactHashes,
    tools: [...toolsByKey.values()],
    rules: [...rulesByKey.values()],
    runs,
    findings,
    diagnostics,
    completeness,
    freshness,
    claimClass: 'imported-tool-claim',
    omittedResultCount,
    unsupportedConstructs: [...unsupportedConstructs].sort(),
    importedAt: `hash:${key}`,
    cacheKey: key,
  };
}

/** @deprecated Use importSarifArtifact — already deterministic. */
export function importSarifArtifactDeterministic(
  request: SarifImportRequest,
): SarifImportSnapshot {
  return importSarifArtifact(request);
}

function failedSnapshot(
  request: SarifImportRequest,
  artifactHashes: ProviderInputArtifact[],
  baseDiagnostics: ProviderDiagnostic[],
  freshness: FreshnessState,
  extra: ProviderDiagnostic[],
): SarifImportSnapshot {
  const diagnostics = [...baseDiagnostics, ...extra];
  const cfgHash = configHash({
    uriBaseOverrides: request.uriBaseOverrides ?? {},
    limits: mergeImportLimits(request.limits),
  });
  return {
    schemaVersion: INTELLIGENCE_SCHEMA_VERSION,
    providerId: SARIF_PROVIDER_ID,
    providerVersion: SARIF_PROVIDER_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    sourceSnapshotContentHash: request.sourceSnapshotContentHash,
    inventoryContentHash: request.inventory?.inventoryContentHash,
    artifactHashes,
    tools: [],
    rules: [],
    runs: [],
    findings: [],
    diagnostics,
    completeness: 'failed',
    freshness,
    claimClass: 'imported-tool-claim',
    omittedResultCount: 0,
    unsupportedConstructs: [],
    importedAt: `hash:${cfgHash}`,
    cacheKey: cacheKey({
      providerVersion: SARIF_PROVIDER_VERSION,
      schemaVersion: INTELLIGENCE_SCHEMA_VERSION,
      configHash: cfgHash,
      artifactHashes: artifactHashes.map((a) => a.sha256),
      sourceSnapshotHash: request.sourceSnapshotContentHash,
    }),
  };
}

function resolveLocations(input: {
  projectRoot: string;
  resultRec: Record<string, unknown>;
  artifactsArr: unknown[];
  uriBases: Map<string, string>;
  limits: ImportLimits;
  diagnostics: ProviderDiagnostic[];
  runIndex: number;
  completenessRef: { value: AnalysisCompleteness };
}): { resolved: ResolvedSourceLocation[]; completeness: AnalysisCompleteness } {
  const out: ResolvedSourceLocation[] = [];
  let completeness = input.completenessRef.value;
  const locs = asArray(input.resultRec.locations) ?? [];
  const limited = locs.slice(0, input.limits.maxLocationsPerResult);
  if (locs.length > input.limits.maxLocationsPerResult) {
    input.diagnostics.push({
      code: 'TOO_MANY_LOCATIONS',
      severity: 'warning',
      message: `Result locations truncated to ${input.limits.maxLocationsPerResult}`,
      stage: 'normalize',
      runIndex: input.runIndex,
    });
    completeness = 'partial';
  }

  for (const locUnknown of limited) {
    const loc = asRecord(locUnknown);
    const physical = asRecord(loc?.physicalLocation);
    if (!physical) {
      out.push({
        resolution: 'unresolved',
        rejectionReason: 'missing-physicalLocation',
      });
      continue;
    }

    const artifactLocation = asRecord(physical.artifactLocation);
    let uri = typeof artifactLocation?.uri === 'string' ? artifactLocation.uri : undefined;
    const uriBaseId =
      typeof artifactLocation?.uriBaseId === 'string' ? artifactLocation.uriBaseId : undefined;
    const artifactIndex =
      typeof artifactLocation?.index === 'number' ? artifactLocation.index : undefined;

    if (uri === undefined && artifactIndex !== undefined) {
      const art = asRecord(input.artifactsArr[artifactIndex]);
      const loc2 = asRecord(art?.location);
      if (typeof loc2?.uri === 'string') {
        uri = loc2.uri;
      } else if (typeof art?.location === 'string') {
        uri = art.location;
      } else {
        out.push({
          resolution: 'unresolved',
          rejectionReason: 'invalid-artifact-index',
          artifactIndex,
        });
        continue;
      }
    }

    const resolved = resolveSarifUri(input.projectRoot, uri, uriBaseId, input.uriBases);
    const span = parseRegion(physical.region);

    if (resolved.error) {
      out.push({
        originalUri: uri,
        resolution: resolved.error === 'path-escape-or-symlink' ? 'rejected' : 'unresolved',
        rejectionReason: resolved.error,
        span,
        artifactIndex,
      });
      if (resolved.error === 'path-escape-or-symlink' || resolved.error === 'remote-uri') {
        input.diagnostics.push({
          code: 'LOCATION_REJECTED',
          severity: 'warning',
          message: `Location rejected (${resolved.error})`,
          stage: 'correlate',
          runIndex: input.runIndex,
          detail: uri,
        });
      }
      continue;
    }

    out.push({
      originalUri: uri,
      resolvedPath: resolved.relativePosix,
      span,
      resolution: 'resolved',
      artifactIndex,
    });
  }

  if (out.length === 0) {
    out.push({ resolution: 'unresolved', rejectionReason: 'no-locations' });
  }

  return { resolved: out, completeness };
}
