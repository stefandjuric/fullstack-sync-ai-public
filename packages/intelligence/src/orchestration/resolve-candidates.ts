import type { ArtifactCandidate, LifecycleProviderId } from '../lifecycle/types.js';
import type { IncrementalRefreshRequest } from './types.js';

function nonRejected(
  candidates: readonly ArtifactCandidate[],
  providerId: LifecycleProviderId,
): ArtifactCandidate[] {
  return candidates.filter(
    (c) => c.providerId === providerId && c.detectionConfidence !== 'rejected',
  );
}

/**
 * Resolve an explicit artifact path for a passive import.
 * Refuses silent multi-candidate selection.
 */
export function resolveProviderArtifact(
  providerId: 'sarif' | 'sap-csn' | 'sap-odata',
  candidates: readonly ArtifactCandidate[],
  request: IncrementalRefreshRequest,
): { readonly path: string; readonly candidateId?: string } | { readonly error: string } {
  if (providerId === 'sarif') {
    const selected = request.selectedArtifacts?.sarif;
    if (selected && selected.length > 0) {
      return { path: selected[0]!, candidateId: undefined };
    }
    const configured = request.config?.providers?.sarif?.artifactPaths;
    if (configured && configured.length > 0) {
      return { path: configured[0]!, candidateId: undefined };
    }
    const hits = nonRejected(candidates, 'sarif');
    if (hits.length === 1) {
      return { path: hits[0]!.relativePath, candidateId: hits[0]!.id };
    }
    if (hits.length === 0) {
      return { error: 'No SARIF artifact candidate available for reimport' };
    }
    return {
      error: `Multiple SARIF candidates (${hits.length}) — configure explicit artifactPaths or selectedArtifacts.sarif`,
    };
  }

  if (providerId === 'sap-csn') {
    const selected = request.selectedArtifacts?.['sap-csn'];
    if (selected) {
      return { path: selected };
    }
    const configured =
      request.config?.providers?.['sap-csn']?.artifactPath ??
      request.config?.providers?.['sap-csn']?.artifactPaths?.[0];
    if (configured) {
      return { path: configured };
    }
    const hits = nonRejected(candidates, 'sap-csn');
    if (hits.length === 1) {
      return { path: hits[0]!.relativePath, candidateId: hits[0]!.id };
    }
    if (hits.length === 0) {
      return { error: 'No CSN artifact candidate available for reimport' };
    }
    return {
      error: `Multiple CSN candidates (${hits.length}) — configure explicit artifactPath or selectedArtifacts['sap-csn']`,
    };
  }

  // sap-odata
  const selected = request.selectedArtifacts?.['sap-odata'];
  if (selected) {
    return { path: selected };
  }
  const configured = request.config?.providers?.['sap-odata']?.artifactPaths?.[0];
  if (configured) {
    return { path: configured };
  }
  const hits = nonRejected(candidates, 'sap-odata');
  if (hits.length === 1) {
    return { path: hits[0]!.relativePath, candidateId: hits[0]!.id };
  }
  if (hits.length === 0) {
    return { error: 'No OData artifact candidate available for reimport' };
  }
  return {
    error: `Multiple OData candidates (${hits.length}) — configure explicit artifactPaths or selectedArtifacts['sap-odata']`,
  };
}
