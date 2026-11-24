import { edgesForRelation, type GraphEdge, type ProjectGraphSnapshot } from '@fssync/core';
import { breadthFirst, type EdgeType } from '@fssync/graph';
import type {
  ContextPathEdge,
  ContextPathNode,
  ContextProvenance,
  WalkDirection,
} from './types.js';
import { redactContextText } from './redact.js';
import type { NormalizedRequest } from './validate.js';

interface StepEdge {
  to: string;
  source: string;
  target: string;
  type: EdgeType;
  evidence: string[];
}

export interface RetrievalResult {
  provenance: Map<string, ContextProvenance[]>;
  boundedByDepth: boolean;
  unretrievedBeyondDepth: number;
}

export function retrieveContext(
  snapshot: ProjectGraphSnapshot,
  seedIds: readonly string[],
  request: NormalizedRequest,
): RetrievalResult {
  const nodes = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const allowed = edgesForRelation(request.relation, request.edgeType);
  const selected = snapshot.edges
    .filter((edge) => allowed.has(edge.type))
    .map(stepEdge)
    .sort(compareSteps);
  const outgoing = group(selected, 'source');
  const incoming = group(selected, 'target');
  const directions = walkDirections(request.direction);
  const provenance = new Map<string, ContextProvenance[]>();
  const beyond = new Set<string>();
  let boundedByDepth = false;

  for (const seedId of [...seedIds].sort((left, right) => left.localeCompare(right))) {
    if (!nodes.has(seedId)) continue;
    for (const direction of directions) {
      const steps = direction === 'dependents' ? outgoing : incoming;
      const walk = walkFrom(seedId, steps, request.maxDepth);
      if (walk.beyond.size > 0) boundedByDepth = true;
      for (const id of walk.beyond) beyond.add(id);
      for (const reached of walk.reached) {
        const record = provenanceOf(seedId, direction, reached, nodes);
        const list = provenance.get(reached.id) ?? [];
        list.push(record);
        provenance.set(reached.id, list);
      }
    }
  }

  for (const list of provenance.values()) {
    list.sort(compareProvenance);
  }
  const retrieved = new Set<string>([...seedIds, ...provenance.keys()]);
  let unretrievedBeyondDepth = 0;
  for (const id of [...beyond].sort((left, right) => left.localeCompare(right))) {
    if (!retrieved.has(id)) unretrievedBeyondDepth += 1;
  }
  return { provenance, boundedByDepth, unretrievedBeyondDepth };
}

function walkFrom(
  seedId: string,
  steps: ReadonlyMap<string, StepEdge[]>,
  maxDepth: number,
): {
  reached: { id: string; distance: number; path: string[]; edges: StepEdge[] }[];
  beyond: Set<string>;
} {
  const depth = new Map<string, number>([[seedId, 0]]);
  const previous = new Map<string, { prior: string; edge: StepEdge }>();
  const beyond = new Set<string>();
  const neighbors = (id: string): readonly string[] => {
    const current = depth.get(id) ?? 0;
    const next = steps.get(id) ?? [];
    if (current >= maxDepth) {
      for (const edge of next) {
        if (!depth.has(edge.to)) beyond.add(edge.to);
      }
      return [];
    }
    const ids: string[] = [];
    for (const edge of next) {
      if (ids.length === 0 || ids[ids.length - 1] !== edge.to) ids.push(edge.to);
      if (!depth.has(edge.to)) {
        depth.set(edge.to, current + 1);
        previous.set(edge.to, { prior: id, edge });
      }
    }
    return ids;
  };
  const reached = breadthFirst(seedId, neighbors)
    .slice(1)
    .map((id) => {
      const chain = chainOf(id, seedId, previous);
      return {
        id,
        distance: depth.get(id) ?? chain.edges.length,
        path: chain.path,
        edges: chain.edges,
      };
    });
  return { reached, beyond };
}

function chainOf(
  id: string,
  seedId: string,
  previous: ReadonlyMap<string, { prior: string; edge: StepEdge }>,
): { path: string[]; edges: StepEdge[] } {
  const path = [id];
  const edges: StepEdge[] = [];
  let cursor = id;
  const seen = new Set<string>([id]);
  while (cursor !== seedId) {
    const step = previous.get(cursor);
    if (!step || seen.has(step.prior)) break;
    seen.add(step.prior);
    edges.push(step.edge);
    path.push(step.prior);
    cursor = step.prior;
  }
  path.reverse();
  edges.reverse();
  return { path, edges };
}

function provenanceOf(
  seedId: string,
  direction: WalkDirection,
  reached: { id: string; distance: number; path: string[]; edges: StepEdge[] },
  nodes: ReadonlyMap<string, ProjectGraphSnapshot['nodes'][number]>,
): ContextProvenance {
  const path: ContextPathNode[] = reached.path.map((id) => {
    const node = nodes.get(id);
    return { id, type: node?.type ?? 'FUNCTION', name: node?.name ?? id };
  });
  const edges: ContextPathEdge[] = reached.edges.map((edge) => ({
    source: edge.source,
    target: edge.target,
    type: edge.type,
    evidence: edge.evidence,
  }));
  return { seedId, direction, distance: reached.distance, path, edges };
}

function stepEdge(edge: GraphEdge): StepEdge {
  return {
    to: edge.target,
    source: edge.source,
    target: edge.target,
    type: edge.type,
    evidence: (edge.evidence ?? []).map((item) => redactContextText(item)),
  };
}

function group(edges: readonly StepEdge[], key: 'source' | 'target'): Map<string, StepEdge[]> {
  const grouped = new Map<string, StepEdge[]>();
  for (const edge of edges) {
    const id = edge[key];
    const step = key === 'target' ? { ...edge, to: edge.source } : edge;
    const list = grouped.get(id);
    if (list) list.push(step);
    else grouped.set(id, [step]);
  }
  for (const list of grouped.values()) {
    list.sort(
      (left, right) => left.to.localeCompare(right.to) || left.type.localeCompare(right.type),
    );
  }
  return grouped;
}

function compareSteps(left: StepEdge, right: StepEdge): number {
  return (
    left.source.localeCompare(right.source) ||
    left.target.localeCompare(right.target) ||
    left.type.localeCompare(right.type) ||
    left.evidence.join('\0').localeCompare(right.evidence.join('\0'))
  );
}

function walkDirections(direction: NormalizedRequest['direction']): WalkDirection[] {
  if (direction === 'both') return ['dependencies', 'dependents'];
  return [direction];
}

function compareProvenance(left: ContextProvenance, right: ContextProvenance): number {
  return (
    left.seedId.localeCompare(right.seedId) ||
    left.direction.localeCompare(right.direction) ||
    left.distance - right.distance
  );
}
