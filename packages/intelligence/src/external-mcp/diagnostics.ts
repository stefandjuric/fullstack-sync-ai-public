export function sapCapDocsNotProvisionedMessage(commandPath?: string): string {
  const pathHint = commandPath ? ` (expected ${commandPath})` : '';
  return [
    `SAP CAP documentation provider is not provisioned${pathHint}.`,
    'Provisioning is separate from acquisition and context retrieval.',
    'Run tools/providers/sap-cap-mcp/provision.mjs, then authorize SNAPSHOT acquisition.',
    'Ordinary get_task_context / scan never installs or starts this provider.',
  ].join(' ');
}

export function sapCapDocsDisabledMessage(): string {
  return 'External SAP CAP docs provider mode is DISABLED (default). No process, network, or snapshot reads for this provider.';
}

export function sapCapDocsLiveRejectedMessage(): string {
  return 'LIVE_OPT_IN is not implemented in F15-R2. Use explicit SNAPSHOT acquisition, then passive context consumption.';
}
