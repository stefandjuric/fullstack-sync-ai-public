import path from 'node:path';
import {
  decodePathTraversalTricks,
  isRemoteUri,
  resolveContainedPath,
} from '../path-safety.js';
import type { ImportLimits } from '../limits.js';

export type UriBaseMap = Map<string, string>;

export function buildUriBaseMap(
  projectRoot: string,
  overrides: Readonly<Record<string, string>> | undefined,
  runOriginalUriBaseIds: Record<string, string> | undefined,
  limits: ImportLimits,
): { readonly map: UriBaseMap; readonly diagnostics: string[] } {
  const map: UriBaseMap = new Map();
  const diagnostics: string[] = [];

  const add = (id: string, uri: string, depth = 0): boolean => {
    if (depth > limits.maxUriResolutionDepth) {
      diagnostics.push(`URI base resolution depth exceeded for ${id}`);
      return false;
    }
    if (isRemoteUri(uri)) {
      diagnostics.push(`Remote URI base rejected for ${id}`);
      return false;
    }
    // Recursive uriBaseId references like "%SRCROOT%" are not expanded here beyond map lookup.
    if (uri.includes('%') && map.has(uri.replace(/%/g, ''))) {
      // ignore odd forms
    }
    const contained = resolveContainedPath(projectRoot, uri, { allowMissing: true });
    if (!contained) {
      diagnostics.push(`URI base ${id} escapes project root or is unsafe`);
      return false;
    }
    map.set(id, contained.absolute);
    return true;
  };

  if (overrides) {
    for (const [id, uri] of Object.entries(overrides)) {
      add(id, uri, 0);
    }
  }
  if (runOriginalUriBaseIds) {
    // Resolve in multiple passes for simple chains (base A -> relative using B).
    const pending = { ...runOriginalUriBaseIds };
    let guard = 0;
    while (Object.keys(pending).length > 0 && guard < limits.maxUriResolutionDepth) {
      guard += 1;
      let progress = false;
      for (const id of Object.keys(pending)) {
        const raw = pending[id]!;
        if (/^%[^%]+%$/.test(raw)) {
          const ref = raw.slice(1, -1);
          const base = map.get(ref);
          if (!base) continue;
          if (add(id, base, guard)) {
            delete pending[id];
            progress = true;
          }
          continue;
        }
        // SARIF originalUriBaseIds values are themselves URIs, possibly relative to another base.
        if (raw.includes('%')) {
          const m = /^%([^%]+)%\/?(.*)$/.exec(raw);
          if (m) {
            const ref = m[1]!;
            const rest = m[2] ?? '';
            const base = map.get(ref);
            if (!base) continue;
            const joined = rest ? path.join(base, rest) : base;
            if (add(id, joined, guard)) {
              delete pending[id];
              progress = true;
            }
            continue;
          }
        }
        if (add(id, raw, guard)) {
          delete pending[id];
          progress = true;
        } else {
          delete pending[id];
        }
      }
      if (!progress) {
        for (const id of Object.keys(pending)) {
          diagnostics.push(`Unresolved or cyclic URI base id: ${id}`);
          delete pending[id];
        }
      }
    }
  }

  return { map, diagnostics };
}

export function resolveSarifUri(
  projectRoot: string,
  uri: string | undefined,
  uriBaseId: string | undefined,
  bases: UriBaseMap,
): { readonly absolute?: string; readonly relativePosix?: string; readonly error?: string } {
  if (!uri || uri.trim() === '') {
    return { error: 'missing-uri' };
  }
  const trimmed = decodePathTraversalTricks(uri.trim());
  if (isRemoteUri(trimmed)) {
    return { error: 'remote-uri' };
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^file:/i.test(trimmed)) {
    return { error: 'unsupported-scheme' };
  }

  let candidate = trimmed;
  if (uriBaseId) {
    const base = bases.get(uriBaseId);
    if (!base) {
      return { error: `unknown-uriBaseId:${uriBaseId}` };
    }
    if (/^%/.test(trimmed)) {
      return { error: 'unexpanded-uri-base-token' };
    }
    candidate = path.resolve(base, trimmed);
  }

  const contained = resolveContainedPath(projectRoot, candidate, { allowMissing: true });
  if (!contained) {
    return { error: 'path-escape-or-symlink' };
  }
  return { absolute: contained.absolute, relativePosix: contained.relativePosix };
}
