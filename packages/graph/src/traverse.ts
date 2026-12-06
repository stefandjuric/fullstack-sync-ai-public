import { GraphError } from './errors.js';

/**
 * Iterative walks over an unweighted directed graph.
 *
 * `neighborsOf` decides the direction. Impact traversal passes dependents
 * (outgoing edges). Dependency traversal passes dependencies (incoming edges).
 * Neighbor order is the caller's order. The graph passes ids sorted by id,
 * so the visit order does not depend on insertion order.
 *
 * Time is O(V + E) for the nodes and edges the walk can reach.
 * Memory is O(V) for the visited set, the queue or stack, and the result.
 * Neither walk recurses, so a long chain does not grow the JavaScript call stack.
 */
export type NeighborFn = (id: string) => readonly string[];

/** BFS discovery order, including `startId`. Each node is enqueued at most once. */
export function breadthFirst(startId: string, neighborsOf: NeighborFn): readonly string[] {
  const visited = new Set<string>([startId]);
  const order: string[] = [];
  const queue: string[] = [startId];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head]!;
    head += 1;
    order.push(current);
    for (const neighbor of neighborsOf(current)) {
      if (visited.has(neighbor)) continue;
      visited.add(neighbor);
      queue.push(neighbor);
    }
  }
  return order;
}

/**
 * Iterative DFS preorder, including `startId`.
 *
 * Each frame is one recursive call: the node and the index of its next
 * neighbor. The node is marked visited when the frame is created, then the
 * first neighbor is fully explored before the next sibling. Marking a node
 * when it is first seen as a later sibling would visit that sibling before
 * the earlier branch finishes.
 *
 * A neighbor that is already visited is skipped, so a cycle or a self-loop
 * does not visit a node twice. Time is O(V + E). The frame stack is a heap
 * array at most V deep, so a long chain does not use the JavaScript call stack.
 */
export function depthFirst(startId: string, neighborsOf: NeighborFn): readonly string[] {
  const visited = new Set<string>([startId]);
  const order: string[] = [startId];
  const stack: { next: number; neighbors: readonly string[] }[] = [
    { next: 0, neighbors: neighborsOf(startId) },
  ];

  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!;
    if (frame.next === frame.neighbors.length) {
      stack.pop();
      continue;
    }
    const neighbor = frame.neighbors[frame.next]!;
    frame.next += 1;
    if (visited.has(neighbor)) continue;
    visited.add(neighbor);
    order.push(neighbor);
    stack.push({ next: 0, neighbors: neighborsOf(neighbor) });
  }

  return order;
}

/**
 * Shortest unweighted path, including both ends.
 * The same node returns `[fromId]` and does not require a self-loop.
 * When several paths have the same length, sorted neighbor order makes BFS
 * keep the branch that diverges to the smaller id first.
 * Returns null when `toId` is not reachable.
 */
export function shortestPath(
  fromId: string,
  toId: string,
  neighborsOf: NeighborFn,
): readonly string[] | null {
  if (fromId === toId) return [fromId];
  const visited = new Set<string>([fromId]);
  const previous = new Map<string, string>();
  const queue: string[] = [fromId];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head]!;
    head += 1;
    for (const neighbor of neighborsOf(current)) {
      if (visited.has(neighbor)) continue;
      visited.add(neighbor);
      previous.set(neighbor, current);
      if (neighbor === toId) return rebuildPath(previous, fromId, toId);
      queue.push(neighbor);
    }
  }
  return null;
}

/**
 * One cycle per DFS back edge. A self-loop is `[id, id]`.
 * A longer cycle starts and ends at the repeated node.
 * This is not every simple cycle; overlapping cycles produce one entry per back edge.
 * `nodeIds` is the order in which roots are started. The graph passes ids sorted by id.
 * Time is O(V + E). Memory is O(V) plus the size of the reported cycles.
 */
export function findDirectedCycles(
  nodeIds: readonly string[],
  neighborsOf: NeighborFn,
): readonly (readonly string[])[] {
  const white = 0;
  const gray = 1;
  const black = 2;
  const color = new Map<string, number>();
  const cycles: string[][] = [];

  for (const start of nodeIds) {
    if ((color.get(start) ?? white) !== white) continue;
    const stack: { id: string; next: number; neighbors: readonly string[] }[] = [];
    const path: string[] = [];
    color.set(start, gray);
    path.push(start);
    stack.push({ id: start, next: 0, neighbors: neighborsOf(start) });

    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      if (frame.next === frame.neighbors.length) {
        color.set(frame.id, black);
        stack.pop();
        path.pop();
        continue;
      }
      const neighbor = frame.neighbors[frame.next]!;
      frame.next += 1;
      const shade = color.get(neighbor) ?? white;
      if (shade === gray) {
        const at = path.lastIndexOf(neighbor);
        if (at >= 0) cycles.push([...path.slice(at), neighbor]);
        continue;
      }
      if (shade === white) {
        color.set(neighbor, gray);
        path.push(neighbor);
        stack.push({ id: neighbor, next: 0, neighbors: neighborsOf(neighbor) });
      }
    }
  }

  cycles.sort(compareCycles);
  return cycles;
}

function rebuildPath(
  previous: ReadonlyMap<string, string>,
  fromId: string,
  toId: string,
): string[] {
  const path = [toId];
  let cursor = toId;
  while (cursor !== fromId) {
    const prior = previous.get(cursor);
    if (prior === undefined) throw new GraphError('Shortest path reconstruction failed.');
    path.push(prior);
    cursor = prior;
  }
  path.reverse();
  return path;
}

function compareCycles(left: readonly string[], right: readonly string[]): number {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    if (a < b) return -1;
    if (a > b) return 1;
  }
  return left.length - right.length;
}
