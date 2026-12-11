import type { AcquisitionAuthorization, ExecutionMode, ProviderPin } from './types.js';

export class ExternalMcpPolicyError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'DISABLED'
      | 'UNAUTHORIZED_PROVIDER'
      | 'UNAUTHORIZED_TOOL'
      | 'MUTATING_TOOL'
      | 'MODE_FORBIDDEN'
      | 'PROJECT_MISMATCH'
      | 'RECURSIVE_PROVIDER'
      | 'UNSUPPORTED_CAPABILITY'
      | 'NOT_PROVISIONED'
      | 'IDENTITY_MISMATCH'
      | 'CANCELLED',
  ) {
    super(message);
    this.name = 'ExternalMcpPolicyError';
  }
}

export function assertModeAllowsAcquisition(mode: ExecutionMode): void {
  if (mode === 'DISABLED') {
    throw new ExternalMcpPolicyError('External MCP acquisition is DISABLED', 'DISABLED');
  }
  if (mode === 'LIVE_OPT_IN') {
    throw new ExternalMcpPolicyError(
      'LIVE_OPT_IN is not implemented; use SNAPSHOT acquisition',
      'MODE_FORBIDDEN',
    );
  }
  if (mode !== 'SNAPSHOT') {
    throw new ExternalMcpPolicyError(`Unsupported mode: ${String(mode)}`, 'MODE_FORBIDDEN');
  }
}

export function assertAuthorized(
  authz: AcquisitionAuthorization,
  providerId: string,
  toolName: string,
  pin: ProviderPin,
): void {
  assertModeAllowsAcquisition(authz.mode);

  if (!authz.providerIds.includes(providerId)) {
    throw new ExternalMcpPolicyError(
      `Provider not authorized: ${providerId}`,
      'UNAUTHORIZED_PROVIDER',
    );
  }
  if (pin.deniedTools?.includes(toolName)) {
    throw new ExternalMcpPolicyError(
      `Mutating/denied tool rejected: ${toolName}`,
      'MUTATING_TOOL',
    );
  }
  if (!authz.toolNames.includes(toolName)) {
    throw new ExternalMcpPolicyError(
      `Tool not authorized by caller: ${toolName}`,
      'UNAUTHORIZED_TOOL',
    );
  }
  if (!pin.allowedTools.includes(toolName)) {
    throw new ExternalMcpPolicyError(
      `Tool not allowlisted for provider: ${toolName}`,
      'UNAUTHORIZED_TOOL',
    );
  }
}

export function assertNoRecursion(depth: number): void {
  if (depth > 0) {
    throw new ExternalMcpPolicyError(
      'Recursive provider invocation rejected',
      'RECURSIVE_PROVIDER',
    );
  }
}

export function assertProjectIsolation(
  authz: AcquisitionAuthorization,
  expectedRoot: string,
): void {
  const a = authz.projectRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  const b = expectedRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  if (a !== b) {
    throw new ExternalMcpPolicyError(
      'Acquisition projectRoot mismatch',
      'PROJECT_MISMATCH',
    );
  }
}

export function createDisabledAuthz(
  projectId: string,
  projectRoot: string,
): AcquisitionAuthorization {
  return {
    mode: 'DISABLED',
    projectId,
    projectRoot,
    providerIds: [],
    toolNames: [],
    callerId: 'none',
    authorizedAt: new Date(0).toISOString(),
  };
}

export function rejectUnsupportedServerCapability(capability: string): never {
  throw new ExternalMcpPolicyError(
    `Unsupported server-initiated capability rejected: ${capability}`,
    'UNSUPPORTED_CAPABILITY',
  );
}
