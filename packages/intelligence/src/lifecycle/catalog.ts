import type { ProviderKind } from '../types.js';
import {
  CSN_PROVIDER_CAPABILITY,
  SARIF_PROVIDER_CAPABILITY,
} from '../readiness.js';
import { CORRELATION_PROVIDER_ID, CORRELATION_PROVIDER_VERSION } from '../correlation/types.js';
import type {
  ArtifactCandidateKind,
  ImplementationStatus,
  LifecycleProviderId,
} from './types.js';

export interface StaticProviderCatalogEntry {
  readonly providerId: LifecycleProviderId;
  readonly displayName: string;
  readonly kind: ProviderKind;
  readonly implementationStatus: ImplementationStatus;
  readonly artifactDiscoverySupport: boolean;
  readonly passiveImportSupport: boolean;
  readonly requiredArtifactTypes: readonly ArtifactCandidateKind[];
  readonly optionalDependencies: readonly string[];
  readonly correlationSupport: 'full' | 'hooks-only' | 'none';
  readonly knownLimitations: readonly string[];
  readonly summary: string;
}

/**
 * Deterministic static readiness catalog for F14.5.
 * Planned providers are never advertised as implemented.
 */
export const PROVIDER_READINESS_CATALOG: readonly StaticProviderCatalogEntry[] = [
  {
    providerId: 'sarif',
    displayName: SARIF_PROVIDER_CAPABILITY.identity.displayName,
    kind: SARIF_PROVIDER_CAPABILITY.identity.kind,
    implementationStatus: 'implemented',
    artifactDiscoverySupport: true,
    passiveImportSupport: true,
    requiredArtifactTypes: ['sarif'],
    optionalDependencies: [],
    correlationSupport: 'full',
    knownLimitations: [
      'Does not execute scanners.',
      'Remote SARIF URIs are rejected.',
      'Detection of a .sarif path never implies import completed.',
    ],
    summary: SARIF_PROVIDER_CAPABILITY.summary,
  },
  {
    providerId: 'sap-csn',
    displayName: CSN_PROVIDER_CAPABILITY.identity.displayName,
    kind: CSN_PROVIDER_CAPABILITY.identity.kind,
    implementationStatus: 'implemented',
    artifactDiscoverySupport: true,
    passiveImportSupport: true,
    requiredArtifactTypes: ['csn-json'],
    optionalDependencies: [],
    correlationSupport: 'full',
    knownLimitations: [
      'Does not invoke cds / cds build / cds serve.',
      'Not every JSON file is CSN — filename + light structural hints only.',
      'Authentic SAP compiler corpus validation remains outstanding.',
    ],
    summary: CSN_PROVIDER_CAPABILITY.summary,
  },
  {
    providerId: 'cross-provider-correlation',
    displayName: 'Cross-provider correlation',
    kind: 'native-analyzer',
    implementationStatus: 'implemented',
    artifactDiscoverySupport: false,
    passiveImportSupport: false,
    requiredArtifactTypes: ['correlation-snapshot'],
    optionalDependencies: ['sap-csn', 'sarif'],
    correlationSupport: 'full',
    knownLimitations: [
      'Library API only — no MCP/CLI wiring in F14.5.',
      'Does not mutate the dependency graph.',
      'Stale or missing provider fingerprints invalidate correlation freshness.',
    ],
    summary: `Passive F14.4 correlation (${CORRELATION_PROVIDER_ID}@${CORRELATION_PROVIDER_VERSION}).`,
  },
  {
    providerId: 'sap-odata',
    displayName: 'SAP OData metadata (discovery-only)',
    kind: 'artifact-importer',
    implementationStatus: 'discovery-only',
    artifactDiscoverySupport: true,
    passiveImportSupport: false,
    requiredArtifactTypes: ['odata-metadata'],
    optionalDependencies: ['sap-csn'],
    correlationSupport: 'hooks-only',
    knownLimitations: [
      'Discovery only in F14.5 — no OData importer.',
      'No live $metadata fetch.',
      'No XML parser dependency for discovery; content hints are string-based.',
      'Passive importer planned as a dedicated follow-up (F14.5.x before F14.6).',
    ],
    summary:
      'Discovers local compiler-produced or exported OData metadata XML candidates. Does not import or fetch.',
  },
  {
    providerId: 'openapi-cap',
    displayName: 'CAP-generated OpenAPI candidates',
    kind: 'artifact-importer',
    implementationStatus: 'discovery-only',
    artifactDiscoverySupport: true,
    passiveImportSupport: false,
    requiredArtifactTypes: ['openapi-json', 'openapi-yaml'],
    optionalDependencies: ['openapi'],
    correlationSupport: 'hooks-only',
    knownLimitations: [
      'Discovery of CAP-generated OpenAPI candidates only.',
      'Reuses existing @fssync/openapi — no duplicate OpenAPI parser/importer.',
      'Does not invoke cds to generate OpenAPI.',
    ],
    summary:
      'Discovers local CAP-generated OpenAPI JSON/YAML candidates for correlation with existing OpenAPI architecture.',
  },
  {
    providerId: 'sap-fiori',
    displayName: 'SAP Fiori / UI5 (hook-only)',
    kind: 'artifact-importer',
    implementationStatus: 'hook-only',
    artifactDiscoverySupport: false,
    passiveImportSupport: false,
    requiredArtifactTypes: [],
    optionalDependencies: ['sap-csn'],
    correlationSupport: 'hooks-only',
    knownLimitations: [
      'Fiori remains hook-only — no importer in F14.5.',
      'Correlation may emit identity hooks only.',
    ],
    summary: 'Hook-only Fiori identity surface from F14.4. No discovery or import.',
  },
] as const;

export function catalogEntry(
  providerId: LifecycleProviderId,
): StaticProviderCatalogEntry {
  const entry = PROVIDER_READINESS_CATALOG.find((p) => p.providerId === providerId);
  if (!entry) {
    throw new Error(`Unknown lifecycle provider: ${providerId}`);
  }
  return entry;
}
