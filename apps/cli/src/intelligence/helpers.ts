import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FssyncConfig } from '@fssync/core';
import type { ProviderLifecycleConfig } from '@fssync/intelligence';
import { deriveProjectId } from '../lifecycle/status.js';

export const INTELLIGENCE_CONFIG_BASENAME = 'fssync.intelligence.json';

export interface LoadedIntelligenceProviderConfig {
  readonly config: ProviderLifecycleConfig;
  readonly enableAutomaticDiscovery: boolean;
  readonly path?: string;
}

export function resolveIntelligenceProjectId(
  projectRoot: string,
  fssyncConfig?: FssyncConfig,
): string {
  return deriveProjectId(projectRoot, fssyncConfig);
}

export function loadIntelligenceProviderConfig(
  projectRoot: string,
  relativePath?: string,
): LoadedIntelligenceProviderConfig {
  const candidates = relativePath
    ? [path.resolve(projectRoot, relativePath)]
    : [
        path.resolve(projectRoot, INTELLIGENCE_CONFIG_BASENAME),
        path.resolve(projectRoot, '.fssync', 'intelligence', 'providers.json'),
      ];
  for (const absolute of candidates) {
    if (!fs.existsSync(absolute)) continue;
    const raw = JSON.parse(fs.readFileSync(absolute, 'utf8')) as {
      providers?: ProviderLifecycleConfig['providers'];
      discoveryRoots?: readonly string[];
      limits?: ProviderLifecycleConfig['limits'];
      enableAutomaticDiscovery?: boolean;
    };
    return {
      config: {
        providers: raw.providers,
        discoveryRoots: raw.discoveryRoots,
        limits: raw.limits,
      },
      enableAutomaticDiscovery: raw.enableAutomaticDiscovery === true,
      path: path.relative(projectRoot, absolute).split(path.sep).join('/'),
    };
  }
  return { config: {}, enableAutomaticDiscovery: false };
}

export function mergeProviderConfig(
  base: ProviderLifecycleConfig,
  overrides: {
    readonly sarif?: readonly string[];
    readonly csn?: string;
    readonly odata?: readonly string[];
  },
): ProviderLifecycleConfig {
  const providers = { ...(base.providers ?? {}) };
  if (overrides.sarif && overrides.sarif.length > 0) {
    providers.sarif = { artifactPaths: [...overrides.sarif] };
  }
  if (overrides.csn) {
    providers['sap-csn'] = { artifactPath: overrides.csn };
  }
  if (overrides.odata && overrides.odata.length > 0) {
    providers['sap-odata'] = { artifactPaths: [...overrides.odata] };
  }
  return {
    ...base,
    providers,
  };
}

export function fingerprintPaths(
  projectRoot: string,
  relativePaths: readonly string[],
): string {
  const hash = createHash('sha256');
  for (const rel of [...relativePaths].sort()) {
    const abs = path.resolve(projectRoot, rel);
    hash.update(rel);
    hash.update('\0');
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      hash.update(fs.readFileSync(abs));
    } else {
      hash.update('missing');
    }
    hash.update('\n');
  }
  return hash.digest('hex');
}

export function collectConfiguredArtifactPaths(config: ProviderLifecycleConfig): string[] {
  const paths: string[] = [];
  for (const p of config.providers?.sarif?.artifactPaths ?? []) paths.push(p);
  const csn =
    config.providers?.['sap-csn']?.artifactPath ??
    config.providers?.['sap-csn']?.artifactPaths?.[0];
  if (csn) paths.push(csn);
  for (const p of config.providers?.['sap-odata']?.artifactPaths ?? []) paths.push(p);
  return paths;
}

export function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}
