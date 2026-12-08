import type { GraphNode } from '@fssync/core';
import type { FeatureDiscoveryAnchor } from '../types.js';
import {
  indexGraph,
  isPageLikeComponent,
  metaRole,
  nodesOfType,
  type IndexedGraph,
} from './graph-index.js';

export function discoverAnchors(graph: IndexedGraph): FeatureDiscoveryAnchor[] {
  const anchors: FeatureDiscoveryAnchor[] = [];
  const seen = new Set<string>();

  const push = (anchor: FeatureDiscoveryAnchor): void => {
    if (seen.has(anchor.id)) return;
    seen.add(anchor.id);
    anchors.push(anchor);
  };

  for (const op of nodesOfType(graph, 'API_OPERATION')) {
    push({
      id: `anchor:op:${op.id}`,
      kind: 'api-operation',
      graphNodeId: op.id,
      label: op.name,
      reason: 'Canonical API_OPERATION node from OpenAPI/backend unification.',
    });
  }

  for (const node of nodesOfType(graph, 'FUNCTION')) {
    if (metaRole(node) !== 'endpoint') continue;
    push({
      id: `anchor:endpoint:${node.id}`,
      kind: 'backend-endpoint',
      graphNodeId: node.id,
      label: node.name,
      reason: 'ASP.NET/Nest endpoint handler with role=endpoint metadata.',
    });
  }

  for (const node of nodesOfType(graph, 'REACT_COMPONENT')) {
    if (!isPageLikeComponent(node)) continue;
    push({
      id: `anchor:page:${node.id}`,
      kind: 'react-page',
      graphNodeId: node.id,
      label: node.name,
      reason: 'Page/form component naming or features/pages path boundary.',
    });
  }

  // Explicit user-action callbacks: functions enclosed by page components that CALL fetch-like API nodes
  for (const node of nodesOfType(graph, 'FUNCTION')) {
    if (!/^(on|handle|submit|create|publish|save|delete)/i.test(node.name)) continue;
    const enclosedBy = graph.dependentsOf.get(node.id) ?? [];
    const hasPageParent = enclosedBy.some((id) => {
      const parent = graph.nodesById.get(id);
      return parent ? isPageLikeComponent(parent) : false;
    });
    // ENCLOSED_BY: source (inner) → target (enclosing). So dependenciesOf(inner) includes enclosing.
    const enclosing = graph.dependenciesOf.get(node.id) ?? [];
    const enclosedInPage = enclosing.some((id) => {
      const parent = graph.nodesById.get(id);
      return parent ? isPageLikeComponent(parent) : false;
    });
    if (!hasPageParent && !enclosedInPage) continue;
    push({
      id: `anchor:action:${node.id}`,
      kind: 'react-action',
      graphNodeId: node.id,
      label: node.name,
      reason: 'Named user-action handler enclosed by a page/form component.',
    });
  }

  return anchors.sort((a, b) => a.id.localeCompare(b.id));
}

export function buildIndexedGraph(
  nodes: readonly GraphNode[],
  edges: Parameters<typeof indexGraph>[1],
): IndexedGraph {
  return indexGraph(nodes, edges);
}
