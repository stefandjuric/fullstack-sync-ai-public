import fs from 'node:fs';
import type { ProviderCapability, ProviderReadiness, SarifImportRequest } from './types.js';
import {
  SARIF_PROVIDER_ID,
  SARIF_PROVIDER_VERSION,
} from './types.js';
import { resolveContainedPath } from './path-safety.js';
import type { CsnImportRequest } from './csn/types.js';
import { CSN_PROVIDER_ID, CSN_PROVIDER_VERSION } from './csn/types.js';

export const SARIF_PROVIDER_CAPABILITY: ProviderCapability = {
  identity: {
    id: SARIF_PROVIDER_ID,
    version: SARIF_PROVIDER_VERSION,
    kind: 'artifact-importer',
    displayName: 'SARIF 2.1.0 passive importer',
  },
  supportedInputFormats: ['sarif-2.1.0+json'],
  network: 'deny',
  childProcess: 'deny',
  summary:
    'Imports local SARIF 2.1.0 JSON as imported-tool-claim findings. Does not execute scanners or fetch remote URIs.',
};

export const CSN_PROVIDER_CAPABILITY: ProviderCapability = {
  identity: {
    id: CSN_PROVIDER_ID,
    version: CSN_PROVIDER_VERSION,
    kind: 'artifact-importer',
    displayName: 'SAP CAP CSN passive importer',
  },
  supportedInputFormats: ['csn+json'],
  network: 'deny',
  childProcess: 'deny',
  summary:
    'Imports compiler-produced CSN JSON as imported-tool-claim semantic model evidence. Does not invoke cds, mutate the dependency graph, or verify runtime CAP behavior.',
};

/**
 * Detection of a `.sarif` / SARIF-looking path never implies import completed.
 */
export function assessProviderReadiness(
  request: Pick<SarifImportRequest, 'projectRoot' | 'artifactPaths'>,
): ProviderReadiness {
  const flags: ProviderReadiness['flags'][number][] = ['provider-available'];
  const notes: string[] = [];
  let technologyDetected = false;

  if (request.artifactPaths.length === 0) {
    notes.push('No artifactPaths configured.');
    return {
      flags: [...flags, 'missing-evidence'],
      technologyDetected: false,
      providerAvailable: true,
      providerConfigured: false,
      notes,
    };
  }

  flags.push('provider-configured');

  for (const artifactPath of request.artifactPaths) {
    const contained = resolveContainedPath(request.projectRoot, artifactPath);
    if (!contained) {
      notes.push(`Artifact path rejected or missing: ${artifactPath}`);
      flags.push('missing-evidence');
      continue;
    }
    technologyDetected = true;
    if (!flags.includes('technology-detected')) flags.push('technology-detected');
    if (!flags.includes('artifact-available')) flags.push('artifact-available');
    const lower = contained.relativePosix.toLowerCase();
    if (!lower.endsWith('.sarif') && !lower.endsWith('.sarif.json') && !lower.endsWith('.json')) {
      notes.push(`Artifact extension is atypical for SARIF: ${contained.relativePosix}`);
    }
    try {
      const st = fs.statSync(contained.absolute);
      if (!st.isFile()) {
        notes.push(`Artifact is not a file: ${contained.relativePosix}`);
      }
    } catch {
      notes.push(`Cannot stat artifact: ${contained.relativePosix}`);
      flags.push('missing-evidence');
    }
  }

  return {
    flags: [...new Set(flags)],
    technologyDetected,
    providerAvailable: true,
    providerConfigured: true,
    notes,
  };
}

/**
 * Detection of a CSN JSON path never implies import completed or CAP runtime support.
 */
export function assessCsnProviderReadiness(
  request: Pick<CsnImportRequest, 'projectRoot' | 'artifactPath'>,
): ProviderReadiness {
  const flags: ProviderReadiness['flags'][number][] = ['provider-available', 'provider-configured'];
  const notes: string[] = [];
  const contained = resolveContainedPath(request.projectRoot, request.artifactPath);
  if (!contained) {
    notes.push(`Artifact path rejected or missing: ${request.artifactPath}`);
    return {
      flags: [...flags, 'missing-evidence'],
      technologyDetected: false,
      providerAvailable: true,
      providerConfigured: true,
      notes,
    };
  }
  flags.push('technology-detected', 'artifact-available');
  const lower = contained.relativePosix.toLowerCase();
  if (!lower.endsWith('.json') && !lower.endsWith('.csn.json') && !lower.endsWith('.csn')) {
    notes.push(`Artifact extension is atypical for CSN: ${contained.relativePosix}`);
  }
  try {
    const st = fs.statSync(contained.absolute);
    if (!st.isFile()) {
      notes.push(`Artifact is not a file: ${contained.relativePosix}`);
      flags.push('missing-evidence');
    }
  } catch {
    notes.push(`Cannot stat artifact: ${contained.relativePosix}`);
    flags.push('missing-evidence');
  }
  return {
    flags: [...new Set(flags)],
    technologyDetected: true,
    providerAvailable: true,
    providerConfigured: true,
    notes,
  };
}
