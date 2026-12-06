import type { GraphNode, ProjectGraphSnapshot } from '@fssync/core';
import type { AmbiguousMatch, AmbiguousSeed, MissingSeed, ResolvedSeed } from './types.js';
import type { NormalizedSeed } from './validate.js';

export interface LookupResult {
  resolved: ResolvedSeed[];
  ambiguous: AmbiguousSeed[];
  missing: MissingSeed[];
  expandNodeIds: string[];
}

export function lookupSeeds(
  snapshot: ProjectGraphSnapshot,
  seeds: readonly NormalizedSeed[],
): LookupResult {
  const nodes = snapshot.nodes;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const resolved: ResolvedSeed[] = [];
  const ambiguous: AmbiguousSeed[] = [];
  const missing: MissingSeed[] = [];
  const expand: string[] = [];
  const seenExpand = new Set<string>();

  for (const seed of seeds) {
    if (seed.kind === 'nodeId') {
      const node = seed.nodeId ? byId.get(seed.nodeId) : undefined;
      if (!node) {
        missing.push({
          kind: 'nodeId',
          input: seed.input,
          message: `No graph node has id ${JSON.stringify(seed.input)}.`,
        });
        continue;
      }
      addResolved(resolved, expand, seenExpand, {
        kind: 'nodeId',
        input: seed.input,
        nodeId: node.id,
      });
      continue;
    }
    if (seed.kind === 'operation') {
      const nodeId = `operation:${seed.method} ${seed.path}`;
      const node = byId.get(nodeId);
      if (!node || node.type !== 'API_OPERATION') {
        missing.push({
          kind: 'operation',
          input: seed.input,
          message: `No API operation has id ${JSON.stringify(nodeId)}.`,
        });
        continue;
      }
      addResolved(resolved, expand, seenExpand, {
        kind: 'operation',
        input: seed.input,
        nodeId: node.id,
      });
      continue;
    }
    if (seed.kind === 'file') {
      const matches = nodes
        .filter((node) => node.filePath === seed.file)
        .sort((left, right) => left.id.localeCompare(right.id));
      if (matches.length === 0) {
        missing.push({
          kind: 'file',
          input: seed.input,
          message: `No graph node has file ${JSON.stringify(seed.input)}.`,
        });
        continue;
      }
      for (const node of matches) {
        addResolved(resolved, expand, seenExpand, {
          kind: 'file',
          input: seed.input,
          nodeId: node.id,
        });
      }
      continue;
    }
    const name = seed.name ?? '';
    const matches = nodes
      .filter(
        (node) => node.name === name && (seed.file === undefined || node.filePath === seed.file),
      )
      .sort((left, right) => left.id.localeCompare(right.id));
    if (matches.length === 0) {
      missing.push({
        kind: 'symbol',
        input: seed.input,
        message: `No graph node is named ${JSON.stringify(name)}${seed.file ? ` in ${JSON.stringify(seed.file)}` : ''}.`,
      });
      continue;
    }
    if (matches.length > 1) {
      ambiguous.push({
        kind: 'symbol',
        input: seed.input,
        name,
        file: seed.file ?? null,
        matches: matches.map(matchOf),
      });
      continue;
    }
    const only = matches[0];
    if (!only) continue;
    addResolved(resolved, expand, seenExpand, {
      kind: 'symbol',
      input: seed.input,
      nodeId: only.id,
    });
  }

  return { resolved, ambiguous, missing, expandNodeIds: expand };
}

function addResolved(
  resolved: ResolvedSeed[],
  expand: string[],
  seen: Set<string>,
  seed: ResolvedSeed,
): void {
  resolved.push(seed);
  if (seen.has(seed.nodeId)) return;
  seen.add(seed.nodeId);
  expand.push(seed.nodeId);
}

function matchOf(node: GraphNode): AmbiguousMatch {
  return {
    nodeId: node.id,
    name: node.name,
    type: node.type,
    filePath: node.filePath ?? null,
  };
}
