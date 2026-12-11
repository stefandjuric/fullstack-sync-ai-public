import type { ProviderPin } from './types.js';
import { SAP_CAP_DOCS_PROVIDER_ID } from './types.js';

export interface RegisteredExternalProvider {
  readonly pin: ProviderPin;
  readonly kind: 'managed-external-tool';
  readonly optionalDependency: true;
  readonly defaultMode: 'DISABLED';
  readonly supportedModes: readonly ['DISABLED', 'SNAPSHOT'];
  readonly notes: readonly string[];
}

const SAP_CAP_DOCS_PIN: ProviderPin = {
  providerId: SAP_CAP_DOCS_PROVIDER_ID,
  displayName: 'Official SAP CAP documentation (MCP)',
  expectedServerName: 'cds-mcp',
  expectedVersion: '0.1.0',
  allowedTools: ['search_docs'],
  deniedTools: ['search_model'],
  maxResultBytes: 256_000,
  timeoutMs: 60_000,
  maxConcurrency: 1,
};

const REGISTRY: Record<string, RegisteredExternalProvider> = {
  [SAP_CAP_DOCS_PROVIDER_ID]: {
    pin: SAP_CAP_DOCS_PIN,
    kind: 'managed-external-tool',
    optionalDependency: true,
    defaultMode: 'DISABLED',
    supportedModes: ['DISABLED', 'SNAPSHOT'],
    notes: [
      'Requires separately provisioned @cap-js/mcp-server with onnxruntime-node version override.',
      'Ordinary context loading never starts this provider.',
      'search_model is denied; SNAPSHOT acquisition only.',
    ],
  },
};

export function getRegisteredExternalProvider(
  providerId: string,
): RegisteredExternalProvider | undefined {
  return REGISTRY[providerId];
}

export function listRegisteredExternalProviders(): readonly RegisteredExternalProvider[] {
  return Object.values(REGISTRY);
}

export function sapCapDocsPin(): ProviderPin {
  return { ...SAP_CAP_DOCS_PIN };
}
