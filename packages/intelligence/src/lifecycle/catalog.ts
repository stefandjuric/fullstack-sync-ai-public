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
    displayName: 'SAP OData V4 metadata passive importer',
    kind: 'artifact-importer',
    implementationStatus: 'implemented',
    artifactDiscoverySupport: true,
    passiveImportSupport: true,
    requiredArtifactTypes: ['odata-metadata'],
    optionalDependencies: ['sap-csn'],
    correlationSupport: 'full',
    knownLimitations: [
      'Local OData V4 / V4.01 CSDL XML only — not universal OData compatibility.',
      'OData V2/V3 metadata is rejected (not silently parsed as V4).',
      'No live $metadata fetch; no cds execution.',
      'Imported metadata does not prove runtime endpoints or CAP deployment.',
      'Discovery still does not auto-import.',
    ],
    summary:
      'Imports local OData V4 EDMX metadata as imported-tool-claim evidence and correlates with CSN. Does not fetch or execute.',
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
