import type { AcquisitionAuthorization, ExecutionMode, ProviderPin } from './types.js';

export class PolicyError extends Error {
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
      | 'UNSUPPORTED_CAPABILITY',
  ) {
    super(message);
    this.name = 'PolicyError';
  }
}

export function assertModeAllowsAcquisition(mode: ExecutionMode): void {
  if (mode === 'DISABLED') {
    throw new PolicyError('External MCP acquisition is DISABLED', 'DISABLED');
  }
  if (mode !== 'SNAPSHOT' && mode !== 'LIVE_OPT_IN') {
    throw new PolicyError(`Unsupported mode: ${String(mode)}`, 'MODE_FORBIDDEN');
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
    throw new PolicyError(`Provider not authorized: ${providerId}`, 'UNAUTHORIZED_PROVIDER');
  }
  if (pin.deniedTools?.includes(toolName)) {
    throw new PolicyError(`Mutating/denied tool rejected: ${toolName}`, 'MUTATING_TOOL');
  }
  if (!authz.toolNames.includes(toolName)) {
    throw new PolicyError(`Tool not authorized by caller: ${toolName}`, 'UNAUTHORIZED_TOOL');
  }
  if (!pin.allowedTools.includes(toolName)) {
    throw new PolicyError(`Tool not allowlisted for provider: ${toolName}`, 'UNAUTHORIZED_TOOL');
  }
}

export function assertNoRecursion(depth: number): void {
  if (depth > 0) {
    throw new PolicyError('Recursive provider invocation rejected', 'RECURSIVE_PROVIDER');
  }
}

export function createDisabledAuthz(projectId: string, projectRoot: string): AcquisitionAuthorization {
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
