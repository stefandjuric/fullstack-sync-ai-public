import type { LifecycleProviderId } from '../lifecycle/types.js';
import type { ProviderDependencyEdge } from './types.js';

/**
 * Orchestration-level provider dependencies.
 * These are NOT application dependency-graph edges.
 */
export const PROVIDER_ORCHESTRATION_DEPENDENCIES: readonly ProviderDependencyEdge[] = [
  {
    from: 'cross-provider-correlation',
    to: 'sap-csn',
    requirement: 'required',
    reason: 'CSN is the primary correlation source for useful records',
  },
  {
    from: 'cross-provider-correlation',
    to: 'sarif',
    requirement: 'optional',
    reason: 'CSN↔SARIF pair when SARIF snapshot is available',
  },
  {
    from: 'cross-provider-correlation',
    to: 'sap-odata',
    requirement: 'optional',
    reason: 'CSN↔OData pair when OData snapshot is available',
  },
  {
    from: 'cross-provider-correlation',
    to: 'openapi',
    requirement: 'optional',
    reason: 'CSN↔OpenAPI when operations are supplied by the caller',
  },
  {
    from: 'cross-provider-correlation',
    to: 'documentation',
    requirement: 'optional',
    reason: 'CSN↔docs proposal hooks when documentation targets are supplied',
  },
  {
    from: 'cross-provider-correlation',
    to: 'test-intelligence',
    requirement: 'optional',
    reason: 'CSN↔test subject proposal hooks when test subjects are supplied',
  },
  {
    from: 'sap-odata',
    to: 'sap-csn',
    requirement: 'optional',
    reason: 'OData import stands alone; CSN enables correlation value',
  },
  {
    from: 'sap-fiori',
    to: 'sap-csn',
    requirement: 'optional',
    reason: 'Fiori remains hook-only; identity hooks may reference CSN',
  },
  {
    from: 'openapi-cap',
    to: 'openapi',
    requirement: 'optional',
    reason: 'Discovery-only CAP OpenAPI candidates reuse existing OpenAPI stack',
  },
  {
    from: 'sarif',
    to: 'source-inventory',
    requirement: 'optional',
    reason: 'Inventory improves location correlation; not required for import',
  },
  {
    from: 'sap-csn',
    to: 'source-inventory',
    requirement: 'optional',
    reason: 'Inventory may resolve CDS locations when present',
  },
] as const;

/** Providers that support passive import execution in F14.6. */
export const EXECUTABLE_PASSIVE_PROVIDERS: readonly LifecycleProviderId[] = [
  'sarif',
  'sap-csn',
  'sap-odata',
] as const;

export function dependenciesFor(
  providerId: LifecycleProviderId | 'correlation',
): readonly ProviderDependencyEdge[] {
  const key = providerId === 'correlation' ? 'cross-provider-correlation' : providerId;
  return PROVIDER_ORCHESTRATION_DEPENDENCIES.filter((e) => e.from === key);
}

export function isExecutablePassiveProvider(
  providerId: string,
): providerId is 'sarif' | 'sap-csn' | 'sap-odata' {
  return (EXECUTABLE_PASSIVE_PROVIDERS as readonly string[]).includes(providerId);
}
