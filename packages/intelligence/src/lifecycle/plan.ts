import type { ProviderDiagnostic } from '../types.js';
import type {
  ArtifactCandidate,
  CorrelationFreshnessStatus,
  LifecyclePlanAction,
  LifecycleProviderId,
  ProviderLifecyclePlan,
  ProviderReadinessRecord,
} from './types.js';

function item(
  providerId: ProviderLifecyclePlan['items'][number]['providerId'],
  action: LifecyclePlanAction,
  reason: string,
  blocking: boolean,
  relatedCandidateIds?: readonly string[],
): ProviderLifecyclePlan['items'][number] {
  return { providerId, action, reason, blocking, relatedCandidateIds };
}

/**
 * Bounded read-only lifecycle plan. Never executed by this module.
 */
export function buildProviderLifecyclePlan(input: {
  readonly providers: readonly ProviderReadinessRecord[];
  readonly candidates: readonly ArtifactCandidate[];
  readonly correlation: CorrelationFreshnessStatus;
  readonly diagnostics?: readonly ProviderDiagnostic[];
}): ProviderLifecyclePlan {
  const items: ProviderLifecyclePlan['items'][number][] = [];
  const requiredPassiveImports: LifecycleProviderId[] = [];
  const unsupportedWork: string[] = [];
  const blockedOperations: string[] = [];

  for (const provider of input.providers) {
    switch (provider.lifecycleState) {
      case 'available-unconfigured':
        if (provider.implementationStatus === 'implemented') {
          items.push(
            item(
              provider.providerId,
              'configure-provider',
              'Provider available but unconfigured — supply explicit artifact paths or rely on discovery.',
              false,
            ),
          );
        }
        break;
      case 'configured-artifact-missing':
        items.push(
          item(
            provider.providerId,
            'blocked',
            'Configured artifact is missing.',
            true,
            provider.candidateIds,
          ),
        );
        blockedOperations.push(`${provider.providerId}:configured-artifact-missing`);
        break;
      case 'multiple-candidates':
        items.push(
          item(
            provider.providerId,
            'resolve-multiple-candidates',
            'Multiple valid candidates found — refuse silent selection; configure an explicit path.',
            true,
            provider.candidateIds,
          ),
        );
        blockedOperations.push(`${provider.providerId}:multiple-candidates`);
        break;
      case 'artifact-candidate-unvalidated':
        if (provider.passiveImportSupport) {
          items.push(
            item(
              provider.providerId,
              'passive-import',
              'Validated import not yet present — caller-requested passive import required.',
              false,
              provider.candidateIds,
            ),
          );
          requiredPassiveImports.push(provider.providerId);
        } else if (provider.implementationStatus === 'discovery-only') {
          items.push(
            item(
              provider.providerId,
              'await-importer',
              'Artifact candidate discovered; passive importer not implemented in F14.5.',
              false,
              provider.candidateIds,
            ),
          );
          unsupportedWork.push(`${provider.providerId}:importer-not-implemented`);
        }
        break;
      case 'artifact-invalid':
        items.push(
          item(
            provider.providerId,
            'blocked',
            'Configured or discovered artifact is invalid or oversized.',
            true,
            provider.candidateIds,
          ),
        );
        blockedOperations.push(`${provider.providerId}:artifact-invalid`);
        break;
      case 'snapshot-missing':
        if (provider.passiveImportSupport && provider.candidateIds.length > 0) {
          items.push(
            item(
              provider.providerId,
              'passive-import',
              'Snapshot missing while artifact candidate(s) exist.',
              false,
              provider.candidateIds,
            ),
          );
          requiredPassiveImports.push(provider.providerId);
        } else if (provider.providerId === 'cross-provider-correlation') {
          items.push(
            item(
              'correlation',
              'recompute-correlation',
              'Correlation snapshot missing.',
              false,
            ),
          );
        }
        break;
      case 'snapshot-available-stale':
        if (provider.passiveImportSupport) {
          items.push(
            item(
              provider.providerId,
              'passive-import',
              'Provider snapshot is stale relative to inventory/fingerprint.',
              false,
              provider.candidateIds,
            ),
          );
          requiredPassiveImports.push(provider.providerId);
        }
        break;
      case 'snapshot-corrupt':
        items.push(
          item(
            provider.providerId,
            'replace-corrupt-snapshot',
            'Persisted snapshot is corrupt — re-import or recompute required.',
            true,
          ),
        );
        blockedOperations.push(`${provider.providerId}:snapshot-corrupt`);
        break;
      case 'snapshot-incompatible':
        items.push(
          item(
            provider.providerId,
            'blocked',
            'Persisted snapshot schema/provider/project identity incompatible.',
            true,
          ),
        );
        blockedOperations.push(`${provider.providerId}:snapshot-incompatible`);
        break;
      case 'provider-unsupported':
        items.push(
          item(
            provider.providerId,
            'unsupported-work',
            'Provider is unsupported in this release.',
            false,
          ),
        );
        unsupportedWork.push(`${provider.providerId}:unsupported`);
        break;
      case 'provider-hook-only':
        items.push(
          item(
            provider.providerId,
            'unsupported-work',
            'Provider remains hook-only — no discovery or import.',
            false,
          ),
        );
        unsupportedWork.push(`${provider.providerId}:hook-only`);
        break;
      case 'provider-blocked':
        items.push(
          item(provider.providerId, 'blocked', 'Provider is blocked.', true, provider.candidateIds),
        );
        blockedOperations.push(`${provider.providerId}:blocked`);
        break;
      case 'snapshot-available-current':
      case 'snapshot-incomplete':
        items.push(
          item(
            provider.providerId,
            'none',
            provider.lifecycleState === 'snapshot-available-current'
              ? 'Snapshot available and current.'
              : 'Snapshot incomplete — review diagnostics; no automatic repair.',
            false,
          ),
        );
        break;
      default:
        break;
    }
  }

  const requiredCorrelationRecomputation = input.correlation.recomputationRequired;
  if (requiredCorrelationRecomputation) {
    items.push(
      item(
        'correlation',
        'recompute-correlation',
        input.correlation.reason ?? 'Correlation recomputation required.',
        input.correlation.availability === 'CORRUPT' ||
          input.correlation.availability === 'INCOMPATIBLE',
      ),
    );
  }

  // Stable ordering
  items.sort((a, b) => {
    const p = String(a.providerId).localeCompare(String(b.providerId));
    if (p !== 0) return p;
    return a.action.localeCompare(b.action);
  });

  return {
    items,
    requiredPassiveImports: [...new Set(requiredPassiveImports)].sort(),
    requiredCorrelationRecomputation,
    unsupportedWork: [...new Set(unsupportedWork)].sort(),
    blockedOperations: [...new Set(blockedOperations)].sort(),
    executed: false,
  };
}
