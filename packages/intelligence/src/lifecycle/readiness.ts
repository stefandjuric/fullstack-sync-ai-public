import type { LifecycleStage, ProviderDiagnostic, ProviderReadinessFlag } from '../types.js';
import { PROVIDER_READINESS_CATALOG, catalogEntry } from './catalog.js';
import type {
  ArtifactCandidate,
  ConfigurationStatus,
  LifecycleProviderId,
  ProviderLifecycleConfig,
  ProviderLifecycleState,
  ProviderReadinessRecord,
  ProviderSnapshotStatus,
  StageSignalStatus,
} from './types.js';

function stageSignalsFor(state: ProviderLifecycleState): Partial<Record<LifecycleStage, StageSignalStatus>> {
  const base: Partial<Record<LifecycleStage, StageSignalStatus>> = {
    discover: 'ready',
    plan: 'ready',
    collect: 'not-started',
    validate: 'not-started',
    normalize: 'not-started',
    correlate: 'not-started',
    persist: 'not-started',
    project: 'not-started',
  };

  switch (state) {
    case 'available-unconfigured':
      return { ...base, discover: 'completed-externally', collect: 'blocked' };
    case 'configured-artifact-missing':
      return { ...base, discover: 'completed-externally', collect: 'blocked' };
    case 'artifact-candidate-unvalidated':
    case 'multiple-candidates':
      return { ...base, discover: 'completed-externally', collect: 'required', validate: 'required' };
    case 'artifact-invalid':
      return { ...base, discover: 'completed-externally', validate: 'blocked' };
    case 'snapshot-missing':
      return { ...base, discover: 'completed-externally', persist: 'required' };
    case 'snapshot-available-current':
      return {
        ...base,
        discover: 'completed-externally',
        collect: 'completed-externally',
        validate: 'completed-externally',
        normalize: 'completed-externally',
        persist: 'completed-externally',
        project: 'ready',
      };
    case 'snapshot-available-stale':
      return {
        ...base,
        discover: 'completed-externally',
        persist: 'required',
        correlate: 'required',
      };
    case 'snapshot-corrupt':
    case 'snapshot-incompatible':
      return { ...base, persist: 'blocked' };
    case 'provider-hook-only':
    case 'provider-unsupported':
      return {
        discover: 'unsupported',
        plan: 'unsupported',
        collect: 'unsupported',
        validate: 'unsupported',
        normalize: 'unsupported',
        correlate: state === 'provider-hook-only' ? 'ready' : 'unsupported',
        persist: 'unsupported',
        project: 'unsupported',
      };
    case 'provider-blocked':
      return { ...base, collect: 'blocked', persist: 'blocked' };
    case 'snapshot-incomplete':
      return { ...base, persist: 'completed-externally', project: 'ready' };
    default:
      return base;
  }
}

function classifyPresence(
  candidates: readonly ArtifactCandidate[],
): ProviderReadinessRecord['existingArtifactPresence'] {
  const usable = candidates.filter((c) => c.detectionConfidence !== 'rejected');
  const missingConfigured = candidates.filter(
    (c) =>
      c.origin === 'explicit-config' &&
      c.diagnostics.some((d) => d.code === 'CONFIGURED_ARTIFACT_MISSING'),
  );
  if (missingConfigured.length > 0 && usable.length === 0) return 'configured-missing';
  if (usable.length === 0) return 'none';
  if (usable.length === 1) return 'single';
  return 'multiple';
}

function configurationStatus(
  providerId: LifecycleProviderId,
  config: ProviderLifecycleConfig | undefined,
  candidates: readonly ArtifactCandidate[],
): ConfigurationStatus {
  const providers = config?.providers;
  if (!providers) {
    return candidates.some((c) => c.origin === 'explicit-config') ? 'configured' : 'unconfigured';
  }
  switch (providerId) {
    case 'sarif':
      return (providers.sarif?.artifactPaths?.length ?? 0) > 0 ? 'configured' : 'unconfigured';
    case 'sap-csn': {
      const csn = providers['sap-csn'];
      if (csn?.artifactPath || (csn?.artifactPaths?.length ?? 0) > 0) return 'configured';
      return 'unconfigured';
    }
    case 'sap-odata':
      return (providers['sap-odata']?.artifactPaths?.length ?? 0) > 0 ? 'configured' : 'unconfigured';
    case 'openapi-cap':
      return (providers['openapi-cap']?.artifactPaths?.length ?? 0) > 0 ? 'configured' : 'unconfigured';
    case 'cross-provider-correlation':
    case 'sap-fiori':
      return 'not-applicable';
    default:
      return 'unconfigured';
  }
}

function deriveLifecycleState(input: {
  providerId: LifecycleProviderId;
  implementationStatus: ProviderReadinessRecord['implementationStatus'];
  configurationStatus: ConfigurationStatus;
  presence: ProviderReadinessRecord['existingArtifactPresence'];
  candidates: readonly ArtifactCandidate[];
  snapshot: ProviderSnapshotStatus;
}): ProviderLifecycleState {
  const { implementationStatus, configurationStatus, presence, candidates, snapshot } = input;

  if (implementationStatus === 'hook-only') return 'provider-hook-only';
  if (implementationStatus === 'unsupported' || implementationStatus === 'planned') {
    return 'provider-unsupported';
  }

  if (snapshot.availability === 'BLOCKED') return 'provider-blocked';
  if (snapshot.availability === 'CORRUPT') return 'snapshot-corrupt';
  if (snapshot.availability === 'INCOMPATIBLE') return 'snapshot-incompatible';
  if (snapshot.availability === 'INCOMPLETE') return 'snapshot-incomplete';
  if (snapshot.availability === 'AVAILABLE_STALE') return 'snapshot-available-stale';
  if (snapshot.availability === 'AVAILABLE_CURRENT') return 'snapshot-available-current';

  const rejected = candidates.filter((c) => c.detectionConfidence === 'rejected');
  const invalid = rejected.some((c) =>
    c.diagnostics.some((d) => d.code === 'ARTIFACT_OVERSIZED' || d.code === 'CONFIGURED_PATH_UNSAFE'),
  );
  if (invalid) return 'artifact-invalid';

  if (configurationStatus === 'configured' && presence === 'configured-missing') {
    return 'configured-artifact-missing';
  }

  if (presence === 'multiple' && snapshot.availability === 'MISSING') {
    // F15.1: sap-odata may authorize multiple explicitly configured artifact paths.
    // Discovered-only multiples still refuse silent selection.
    if (
      input.providerId === 'sap-odata' &&
      configurationStatus === 'configured' &&
      candidates.length > 0 &&
      candidates.every((c) => c.origin === 'explicit-config')
    ) {
      return 'snapshot-missing';
    }
    // Multiple candidates without an authoritative snapshot — do not silently choose.
    return 'multiple-candidates';
  }

  if (presence === 'single') {
    if (implementationStatus === 'discovery-only') {
      return 'artifact-candidate-unvalidated';
    }
    if (snapshot.availability === 'MISSING') {
      return 'snapshot-missing';
    }
    return 'artifact-candidate-unvalidated';
  }

  if (configurationStatus === 'unconfigured' && presence === 'none') {
    return 'available-unconfigured';
  }

  if (snapshot.availability === 'MISSING') {
    return configurationStatus === 'configured' ? 'configured-artifact-missing' : 'snapshot-missing';
  }

  return 'available-unconfigured';
}

function readinessFlagsFor(
  state: ProviderLifecycleState,
  presence: ProviderReadinessRecord['existingArtifactPresence'],
  configurationStatus: ConfigurationStatus,
): ProviderReadinessFlag[] {
  const flags: ProviderReadinessFlag[] = ['provider-available'];
  if (configurationStatus === 'configured') flags.push('provider-configured');
  if (presence === 'single' || presence === 'multiple') {
    flags.push('technology-detected', 'artifact-available');
  }
  if (
    state === 'configured-artifact-missing' ||
    state === 'snapshot-missing' ||
    state === 'available-unconfigured'
  ) {
    flags.push('missing-evidence');
  }
  if (state === 'artifact-invalid') flags.push('unsupported-input');
  if (state === 'snapshot-corrupt' || state === 'provider-blocked') flags.push('failed-provider');
  // Never set analysis-completed from discovery alone.
  return [...new Set(flags)];
}

function emptySnapshot(): ProviderSnapshotStatus {
  return {
    availability: 'MISSING',
    freshness: 'unknown',
    artifactFingerprints: [],
    reason: 'no snapshot',
  };
}

/**
 * Build deterministic provider readiness records from catalog + discovery + snapshots.
 * Detection never implies analysis completed.
 */
export function buildProviderReadinessRecords(input: {
  readonly config?: ProviderLifecycleConfig;
  readonly candidates: readonly ArtifactCandidate[];
  readonly snapshots: Partial<Record<LifecycleProviderId, ProviderSnapshotStatus>>;
  readonly extraDiagnostics?: Partial<Record<LifecycleProviderId, readonly ProviderDiagnostic[]>>;
}): ProviderReadinessRecord[] {
  const records: ProviderReadinessRecord[] = [];

  for (const entry of PROVIDER_READINESS_CATALOG) {
    const providerCandidates = input.candidates.filter((c) => c.providerId === entry.providerId);
    const presence = classifyPresence(providerCandidates);
    const configStatus = configurationStatus(entry.providerId, input.config, providerCandidates);
    const snapshot = input.snapshots[entry.providerId] ?? emptySnapshot();
    const lifecycleState = deriveLifecycleState({
      providerId: entry.providerId,
      implementationStatus: entry.implementationStatus,
      configurationStatus: configStatus,
      presence,
      candidates: providerCandidates,
      snapshot,
    });

    const diagnostics: ProviderDiagnostic[] = [
      ...providerCandidates.flatMap((c) => c.diagnostics),
      ...(input.extraDiagnostics?.[entry.providerId] ?? []),
    ];

    // Explicit note: discovery ≠ analysis
    if (presence !== 'none' && entry.passiveImportSupport) {
      diagnostics.push({
        code: 'DETECTION_NOT_ANALYSIS',
        severity: 'info',
        message: 'Artifact detection does not imply completed analysis or import.',
        stage: 'discover',
      });
    }

    records.push({
      providerId: entry.providerId,
      displayName: entry.displayName,
      kind: entry.kind,
      implementationStatus: entry.implementationStatus,
      configurationStatus: configStatus,
      lifecycleState,
      artifactDiscoverySupport: entry.artifactDiscoverySupport,
      passiveImportSupport: entry.passiveImportSupport,
      requiredArtifactTypes: entry.requiredArtifactTypes,
      optionalDependencies: entry.optionalDependencies,
      existingArtifactPresence: presence,
      snapshotAvailability: snapshot.availability,
      snapshotFreshness: snapshot.freshness,
      correlationSupport: entry.correlationSupport,
      knownLimitations: entry.knownLimitations,
      readinessFlags: readinessFlagsFor(lifecycleState, presence, configStatus),
      candidateIds: providerCandidates.map((c) => c.id),
      snapshot,
      stageSignals: stageSignalsFor(lifecycleState),
      diagnostics,
    });
  }

  return records.sort((a, b) => a.providerId.localeCompare(b.providerId));
}

export function staticCatalogProjection() {
  return PROVIDER_READINESS_CATALOG.map((e) => ({
    providerId: e.providerId,
    displayName: e.displayName,
    implementationStatus: e.implementationStatus,
    passiveImportSupport: e.passiveImportSupport,
    artifactDiscoverySupport: e.artifactDiscoverySupport,
    knownLimitations: e.knownLimitations,
  }));
}

export { catalogEntry };
