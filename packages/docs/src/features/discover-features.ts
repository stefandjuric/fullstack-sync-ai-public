import path from 'node:path';
import {
  buildProjectDependencyGraph,
  loadConfig,
  type GraphEdge,
  type GraphNode,
  type ProjectGraphSnapshot,
} from '@fssync/core';
import { featureLogicalId, relationshipLogicalId } from '../identity.js';
import {
  extractBusinessRulesToDocumentation,
  type ExtractBusinessRulesOptions,
} from '../extract/extract-business-rules.js';
import { mergeObservationsPreservingRequirements } from '../persist.js';
import { validateDocumentationArtifact } from '../validate.js';
import type {
  DocumentationArtifact,
  DocumentationDiagnostic,
  DocumentationRelationship,
  DocumentationSnapshot,
  FeatureContextProjection,
  FeatureDiscoveryAnchor,
  FeatureRecord,
  ObservationInventoryReconciliation,
  RuleFeatureAssociation,
} from '../types.js';
import { discoverAnchors, buildIndexedGraph } from './anchors.js';
import {
  associateRulesToFeatures,
  buildOwnerSpans,
  filesForMembers,
  type FeatureMemberIndex,
} from './associate-rules.js';
import { expandFromAnchor, mergeExpansions, type ExpansionResult } from './expand.js';
import { operationGroupKey, type IndexedGraph } from './graph-index.js';
import { applyRelevanceToRules, isBusinessOrientedRelevance } from './relevance.js';
import { projectFeatureContext } from './feature-context.js';

export interface DiscoverFeaturesOptions {
  readonly projectRoot: string;
  readonly sourceSnapshotId: string;
  readonly projectId?: string;
  readonly projectName?: string;
  readonly frontendRoot?: string;
  readonly frontendTsconfig?: string;
  readonly backendRoot?: string;
  readonly openApiPath?: string;
  readonly csharpAnalyzer?: ExtractBusinessRulesOptions['csharpAnalyzer'];
  readonly approvedRequirements?: ExtractBusinessRulesOptions['approvedRequirements'];
  readonly documentationRevision?: number;
  /** Optional prebuilt graph; when omitted, buildProjectDependencyGraph is used. */
  readonly graphSnapshot?: ProjectGraphSnapshot;
  /** Optional prebuilt extraction artifact; when omitted, extractBusinessRulesToDocumentation runs. */
  readonly extractionArtifact?: DocumentationArtifact;
  readonly configPath?: string;
}

export interface FeatureDiscoveryResult {
  readonly artifact: DocumentationArtifact;
  readonly anchors: readonly FeatureDiscoveryAnchor[];
  readonly associations: readonly RuleFeatureAssociation[];
  readonly inventory: ObservationInventoryReconciliation;
  readonly graphNodeCount: number;
  readonly graphEdgeCount: number;
  readonly featureCandidateCount: number;
  readonly featureGroupCount: number;
  readonly diagnostics: readonly DocumentationDiagnostic[];
  readonly analysisLimitations: readonly string[];
}

interface WorkflowCandidate {
  readonly key: string;
  readonly name: string;
  readonly groupKey: string | null;
  readonly anchorIds: string[];
  readonly reasons: string[];
  readonly seedNodeIds: string[];
  expansion: ExpansionResult;
  readonly kind: 'feature' | 'subfeature';
}

/**
 * Deterministic cross-layer feature discovery (F9.3).
 * Uses existing graph + business-rule observations. Never auto-approves.
 */
export function discoverFeaturesToDocumentation(
  options: DiscoverFeaturesOptions,
): FeatureDiscoveryResult {
  const projectRoot = path.resolve(options.projectRoot);
  const configFile = options.configPath
    ? path.resolve(options.configPath)
    : path.join(projectRoot, 'fssync.config.json');
  const graph =
    options.graphSnapshot ??
    buildProjectDependencyGraph({
      projectRoot,
      config: loadConfig(configFile),
    });

  const extraction =
    options.extractionArtifact ??
    extractBusinessRulesToDocumentation({
      projectRoot,
      sourceSnapshotId: options.sourceSnapshotId,
      projectId: options.projectId,
      projectName: options.projectName,
      frontendRoot: options.frontendRoot,
      frontendTsconfig: options.frontendTsconfig,
      backendRoot: options.backendRoot,
      csharpAnalyzer: options.csharpAnalyzer,
      approvedRequirements: options.approvedRequirements,
      documentationRevision: options.documentationRevision,
    }).artifact;

  const indexed = buildIndexedGraph(graph.nodes, graph.edges);
  const anchors = discoverAnchors(indexed);

  // Stage A+B+C — workflow candidates from API operations primarily
  const workflows = buildWorkflowCandidates(indexed, anchors);
  const { features, memberIndex, relationships, diagnostics } = materializeFeatures(
    workflows,
    indexed,
    extraction.snapshot,
    graph.symbolSpans,
  );

  const rulesWithRelevance = applyRelevanceToRules(
    extraction.snapshot.businessRules,
    extraction.snapshot.evidence,
  );

  const associated = associateRulesToFeatures({
    rules: rulesWithRelevance,
    evidence: extraction.snapshot.evidence,
    features,
    // Associate to leaf/subfeature/shared candidates only — not aggregate groups.
    memberIndex: memberIndex.filter((m) => {
      const f = features.find((x) => x.id === m.featureId);
      return f?.featureKind !== 'feature-group';
    }),
    graph: indexed,
  });

  // Attach rule ids onto features without duplicating rule bodies
  const featuresWithRules = features.map((f) => {
    const ruleIds = associated.associations
      .filter((a) => a.featureId === f.id && a.membership !== 'unassigned')
      .map((a) => a.ruleId)
      .sort((a, b) => a.localeCompare(b));
    const uniqueRuleIds = [...new Set(ruleIds)];
    return { ...f, businessRuleIds: uniqueRuleIds };
  });

  const featureRels: DocumentationRelationship[] = [
    ...relationships,
    ...associated.associations
      .filter((a) => a.featureId)
      .map((a) => ({
        id: relationshipLogicalId({
          kind:
            a.membership === 'ambiguous'
              ? 'feature-ambiguous-membership'
              : a.membership === 'shared'
                ? 'feature-shares-dependency'
                : 'feature-contains-rule',
          fromId: a.featureId!,
          toId: a.ruleId,
        }),
        kind:
          a.membership === 'ambiguous'
            ? ('feature-ambiguous-membership' as const)
            : a.membership === 'shared'
              ? ('feature-shares-dependency' as const)
              : ('feature-contains-rule' as const),
        fromId: a.featureId!,
        toId: a.ruleId,
        origin: 'source-backed' as const,
        confidence:
          a.membership === 'direct' ? ('high' as const) : a.membership === 'ambiguous' ? ('low' as const) : ('medium' as const),
        note: a.note,
        evidenceIds: a.evidenceIds,
      })),
  ];

  const analysisLimitations = unique([
    ...extraction.snapshot.analysisLimitations,
    'F9.3 feature candidates are discovered-candidate only; not human-approved feature definitions.',
    'Static graph relationships are not verified runtime execution sequences.',
    'Shared infrastructure (auth, helpers, cross-cutting DTOs) does not imply shared business features.',
    'Inferred workflow ordering is template-based and labeled as inferred when rendered.',
    'Unsupported dynamic relationships remain unresolved rather than forced into a feature.',
  ]);

  let snapshot: DocumentationSnapshot = {
    ...extraction.snapshot,
    identity: {
      ...extraction.snapshot.identity,
      projectId: options.projectId ?? extraction.snapshot.identity.projectId,
      projectName: options.projectName ?? extraction.snapshot.identity.projectName,
      analyzerVersions: {
        ...extraction.snapshot.identity.analyzerVersions,
        'docs-features': 'f9.4',
      },
    },
    documentationRevision: options.documentationRevision ?? extraction.snapshot.documentationRevision,
    features: featuresWithRules.sort((a, b) => a.id.localeCompare(b.id)),
    businessRules: associated.rulesWithFeatures,
    relationships: dedupeRels([
      ...extraction.snapshot.relationships,
      ...featureRels,
    ]),
    diagnostics: [
      ...extraction.snapshot.diagnostics,
      ...diagnostics,
      ...associated.diagnostics,
    ],
    unresolvedNotes: unique([
      ...extraction.snapshot.unresolvedNotes,
      ...associated.associations
        .filter((a) => a.membership === 'unassigned')
        .map((a) => `Unassigned observation ${a.ruleId}`),
      ...associated.associations
        .filter((a) => a.membership === 'ambiguous')
        .map((a) =>
          a.featureId
            ? `Ambiguous membership for ${a.ruleId} → ${a.featureId}`
            : `Ambiguous file-level ownership for ${a.ruleId}`,
        ),
    ]),
    analysisLimitations: unique([
      ...analysisLimitations,
      'F9.4: file-level proximity is not proof of direct feature membership.',
      'F9.4: span/handler ownership preferred; unresolved owners emit diagnostics.',
    ]),
  };

  if (options.approvedRequirements && options.approvedRequirements.length > 0) {
    snapshot = mergeObservationsPreservingRequirements(snapshot, options.approvedRequirements);
  }

  const artifact = validateDocumentationArtifact({
    snapshot,
    execution: {
      generator: '@fssync/docs/discoverFeaturesToDocumentation',
    },
  });

  return {
    artifact,
    anchors,
    associations: associated.associations,
    inventory: associated.inventory,
    graphNodeCount: graph.nodeCount,
    graphEdgeCount: graph.edgeCount,
    featureCandidateCount: featuresWithRules.filter((f) => f.featureKind !== 'feature-group').length,
    featureGroupCount: featuresWithRules.filter((f) => f.featureKind === 'feature-group').length,
    diagnostics: artifact.snapshot.diagnostics,
    analysisLimitations: artifact.snapshot.analysisLimitations,
  };
}

export function getFeatureContextProjection(
  result: FeatureDiscoveryResult,
  featureId: string,
  view: 'summary' | 'detailed' = 'summary',
): FeatureContextProjection {
  return projectFeatureContext(result.artifact.snapshot, featureId, view);
}

function buildWorkflowCandidates(
  graph: IndexedGraph,
  anchors: readonly FeatureDiscoveryAnchor[],
): WorkflowCandidate[] {
  const byOp = new Map<string, WorkflowCandidate>();

  for (const anchor of anchors.filter((a) => a.kind === 'api-operation' && a.graphNodeId)) {
    const opId = anchor.graphNodeId!;
    const expansion = expandFromAnchor(graph, opId);
    const groupKey = operationGroupKey(opId) ?? null;
    const name = humanizeOperation(opId);
    byOp.set(opId, {
      key: opId,
      name,
      groupKey,
      anchorIds: [anchor.id],
      reasons: [anchor.reason],
      seedNodeIds: [opId],
      expansion,
      kind: 'subfeature',
    });
  }

  // Attach page/action anchors to operations they reach via CONSUMES_API neighborhood
  for (const anchor of anchors.filter((a) => a.kind === 'react-page' || a.kind === 'react-action')) {
    if (!anchor.graphNodeId) continue;
    const expansion = expandFromAnchor(graph, anchor.graphNodeId);
    const ops = expansion.apiOperations
      .map((name) => [...graph.nodesById.values()].find((n) => n.type === 'API_OPERATION' && n.name === name)?.id)
      .filter((id): id is string => Boolean(id));

    if (ops.length === 1) {
      const wf = byOp.get(ops[0]!);
      if (wf) {
        wf.anchorIds.push(anchor.id);
        wf.reasons.push(anchor.reason);
        wf.seedNodeIds.push(anchor.graphNodeId);
        const merged = mergeExpansions([wf.expansion, expansion]);
        wf.expansion = {
          ...merged,
          apiOperations: pinApiOperations(wf.key, merged.apiOperations, graph),
        };
        continue;
      }
    }

    if (ops.length === 0) {
      // Frontend-only capability
      byOp.set(`fe-only:${anchor.graphNodeId}`, {
        key: `fe-only:${anchor.graphNodeId}`,
        name: `Frontend: ${anchor.label}`,
        groupKey: null,
        anchorIds: [anchor.id],
        reasons: [anchor.reason, 'No linked API_OPERATION; frontend-only candidate.'],
        seedNodeIds: [anchor.graphNodeId],
        expansion,
        kind: 'feature',
      });
      continue;
    }

    // Ambiguous multi-op page: record note only — do not merge expansions across workflows.
    for (const opId of ops) {
      const wf = byOp.get(opId);
      if (!wf) continue;
      wf.reasons.push(
        `Page/action ${anchor.label} also reaches this operation; multi-op page kept as separate workflows (expansion not merged).`,
      );
      wf.anchorIds.push(anchor.id);
    }
  }

  // Final pin: each operation-seeded workflow keeps only its own API operation.
  for (const wf of byOp.values()) {
    if (wf.key.startsWith('operation:')) {
      wf.expansion = {
        ...wf.expansion,
        apiOperations: pinApiOperations(wf.key, wf.expansion.apiOperations, graph),
      };
    }
  }

  // Backend-only endpoints not already covered via operation unification
  for (const anchor of anchors.filter((a) => a.kind === 'backend-endpoint' && a.graphNodeId)) {
    const already = [...byOp.values()].some((wf) =>
      wf.expansion.memberNodeIds.includes(anchor.graphNodeId!),
    );
    if (already) continue;
    const expansion = expandFromAnchor(graph, anchor.graphNodeId!);
    if (expansion.apiOperations.length > 0) continue;
    byOp.set(`be-only:${anchor.graphNodeId}`, {
      key: `be-only:${anchor.graphNodeId}`,
      name: `Backend: ${anchor.label}`,
      groupKey: null,
      anchorIds: [anchor.id],
      reasons: [anchor.reason, 'Endpoint without unified frontend consumer.'],
      seedNodeIds: [anchor.graphNodeId!],
      expansion,
      kind: 'feature',
    });
  }

  return [...byOp.values()].sort((a, b) => a.key.localeCompare(b.key));
}

function materializeFeatures(
  workflows: readonly WorkflowCandidate[],
  graph: IndexedGraph,
  base: DocumentationSnapshot,
  symbolSpans?: ProjectGraphSnapshot['symbolSpans'],
): {
  features: FeatureRecord[];
  memberIndex: FeatureMemberIndex[];
  relationships: DocumentationRelationship[];
  diagnostics: DocumentationDiagnostic[];
} {
  const features: FeatureRecord[] = [];
  const memberIndex: FeatureMemberIndex[] = [];
  const relationships: DocumentationRelationship[] = [];
  const diagnostics: DocumentationDiagnostic[] = [];

  const groups = new Map<string, WorkflowCandidate[]>();
  for (const wf of workflows) {
    if (!wf.groupKey) continue;
    const list = groups.get(wf.groupKey) ?? [];
    list.push(wf);
    groups.set(wf.groupKey, list);
  }

  const parentByGroup = new Map<string, string>();
  for (const [groupKey, members] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (members.length < 2) continue;
    const parentId = featureLogicalId({
      name: `Group ${groupKey}`,
      entryPoints: [groupKey, ...members.map((m) => m.key)].sort(),
    });
    parentByGroup.set(groupKey, parentId);
    const merged = mergeExpansions(members.map((m) => m.expansion));
    features.push({
      id: parentId,
      revision: 1,
      name: `Feature group ${groupKey}`,
      description:
        `Discovered feature group for API path prefix ${groupKey}. ` +
        `Contains ${members.length} related workflow candidates. ` +
        `Group membership is structural (shared path prefix), not a claim of identical business intent.`,
      scope: groupKey,
      entryPoints: [groupKey],
      frontendSymbolRefs: merged.frontendSymbolRefs,
      apiOperations: merged.apiOperations,
      backendSymbolRefs: merged.backendSymbolRefs,
      dtoRefs: merged.dtoRefs,
      persistenceRefs: merged.persistenceRefs,
      businessRuleIds: [],
      requirementIds: base.requirements
        .filter((r) => r.featureIds.length === 0)
        .map((r) => r.id)
        .slice(0, 0),
      testIds: merged.testIds,
      evidenceIds: [],
      confidence: 'medium',
      observationClassification: 'inferred',
      candidateStatus: 'discovered-candidate',
      featureKind: 'feature-group',
      discoveryAnchorIds: unique(members.flatMap((m) => m.anchorIds)),
      discoveryReasons: [
        `Grouped by shared API path prefix ${groupKey}.`,
        'Subfeatures remain separate workflows.',
      ],
      sharedDependencyRefs: merged.sharedDependencyIds,
      unresolvedRelationshipNotes: merged.unresolvedNotes,
    });
    memberIndex.push({
      featureId: parentId,
      memberNodeIds: new Set(merged.memberNodeIds),
      memberFiles: filesForMembers(graph, merged.memberNodeIds),
      ownerSpans: buildOwnerSpans(graph, merged.memberNodeIds, symbolSpans),
      groupKey,
    });
  }

  // Stage D — detect excessive overlap between unrelated workflows
  for (let i = 0; i < workflows.length; i++) {
    for (let j = i + 1; j < workflows.length; j++) {
      const a = workflows[i]!;
      const b = workflows[j]!;
      if (a.groupKey && a.groupKey === b.groupKey) continue;
      const overlap = intersection(a.expansion.memberNodeIds, b.expansion.memberNodeIds).filter(
        (id) => !a.expansion.sharedDependencyIds.includes(id) && !b.expansion.sharedDependencyIds.includes(id),
      );
      if (overlap.length >= 3) {
        diagnostics.push({
          code: 'FEATURE_OVERLAP',
          severity: 'warning',
          message: `Unrelated workflows ${a.name} and ${b.name} share ${overlap.length} non-shared members; membership left unmerged.`,
          relatedIds: [a.key, b.key, ...overlap.slice(0, 5)],
        });
      }
    }
  }

  for (const wf of workflows) {
    const parentFeatureId = wf.groupKey ? parentByGroup.get(wf.groupKey) : undefined;
    const id = featureLogicalId({
      name: wf.name,
      entryPoints: [...wf.seedNodeIds].sort(),
    });
    const actors = inferActors(wf.expansion, graph);
    features.push({
      id,
      revision: 1,
      name: wf.name,
      description: buildFeatureDescription(wf),
      scope: wf.groupKey ?? wf.key,
      actors: actors.length > 0 ? actors : undefined,
      entryPoints: unique([...wf.expansion.apiOperations, ...wf.seedNodeIds]),
      frontendSymbolRefs: wf.expansion.frontendSymbolRefs,
      apiOperations: wf.expansion.apiOperations,
      backendSymbolRefs: wf.expansion.backendSymbolRefs,
      dtoRefs: wf.expansion.dtoRefs,
      persistenceRefs: wf.expansion.persistenceRefs,
      businessRuleIds: [],
      requirementIds: [],
      testIds: wf.expansion.testIds,
      evidenceIds: [],
      confidence: wf.expansion.apiOperations.length > 0 && wf.expansion.frontendSymbolRefs.length > 0 ? 'high' : 'medium',
      observationClassification: 'observed',
      candidateStatus: 'discovered-candidate',
      featureKind: parentFeatureId ? 'subfeature' : 'feature',
      parentFeatureId,
      discoveryAnchorIds: unique(wf.anchorIds),
      discoveryReasons: unique(wf.reasons),
      sharedDependencyRefs: wf.expansion.sharedDependencyIds,
      unresolvedRelationshipNotes: wf.expansion.unresolvedNotes,
    });
    memberIndex.push({
      featureId: id,
      memberNodeIds: new Set(wf.expansion.memberNodeIds),
      memberFiles: filesForMembers(graph, wf.expansion.memberNodeIds),
      ownerSpans: buildOwnerSpans(graph, wf.expansion.memberNodeIds, symbolSpans),
      parentFeatureId,
      groupKey: wf.groupKey ?? undefined,
    });

    if (parentFeatureId) {
      relationships.push({
        id: relationshipLogicalId({
          kind: 'feature-parent-of',
          fromId: parentFeatureId,
          toId: id,
        }),
        kind: 'feature-parent-of',
        fromId: parentFeatureId,
        toId: id,
        origin: 'inferred',
        confidence: 'medium',
        note: 'Parent feature-group inferred from shared API path prefix.',
      });
    }

    // API operations and shared graph deps stay on FeatureRecord fields.
    // Relationship toId must reference documentation entities (validate.ts),
    // so graph node / operation name targets are not emitted as relationships.
  }

  // Link approved requirements that already reference feature ids (none for candidates)
  for (const req of base.requirements) {
    for (const fid of req.featureIds) {
      if (!features.some((f) => f.id === fid)) continue;
      relationships.push({
        id: relationshipLogicalId({
          kind: 'requirement-associated-with-feature',
          fromId: req.id,
          toId: fid,
        }),
        kind: 'requirement-associated-with-feature',
        fromId: req.id,
        toId: fid,
        origin: 'human-approved',
        confidence: 'high',
      });
    }
  }

  return {
    features,
    memberIndex,
    relationships: dedupeRels(relationships),
    diagnostics,
  };
}

function buildFeatureDescription(wf: WorkflowCandidate): string {
  const parts = [
    `Discovered feature candidate anchored on ${wf.seedNodeIds.join(', ')}.`,
    wf.expansion.apiOperations.length
      ? `API operations: ${wf.expansion.apiOperations.join(', ')}.`
      : 'No linked API operations observed.',
    wf.expansion.frontendSymbolRefs.length
      ? `Frontend symbols linked: ${wf.expansion.frontendSymbolRefs.length}.`
      : 'No frontend symbols linked.',
    wf.expansion.backendSymbolRefs.length
      ? `Backend symbols linked: ${wf.expansion.backendSymbolRefs.length}.`
      : 'No backend symbols linked.',
    'This is a discovered candidate, not an approved feature definition.',
    'Relationships are static and source-backed; runtime sequencing is not verified.',
  ];
  return parts.join(' ');
}

function humanizeOperation(opId: string): string {
  const m = opId.match(/^operation:([A-Z]+)\s+(\/\S+)/);
  if (!m) return opId;
  const method = m[1]!;
  const pathName = m[2]!;
  const leaf = pathName.split('/').filter((p) => p && !/^\{/.test(p));
  const label = leaf.slice(-2).join(' ') || pathName;
  return `${method} ${label}`.replace(/\s+/g, ' ');
}

function pinApiOperations(
  seedKey: string,
  ops: readonly string[],
  graph: IndexedGraph,
): string[] {
  if (!seedKey.startsWith('operation:')) return unique([...ops]);
  const seedNode = graph.nodesById.get(seedKey);
  if (!seedNode) return unique([...ops]);
  return [seedNode.name];
}

function inferActors(expansion: ExpansionResult, graph: IndexedGraph): string[] {
  const actors = new Set<string>();
  for (const id of expansion.memberNodeIds) {
    const node = graph.nodesById.get(id);
    const auth = node?.metadata?.authMetadata;
    if (Array.isArray(auth)) {
      for (const item of auth) {
        if (typeof item === 'string') {
          const role = item.match(/Roles?\s*=\s*"([^"]+)"/i)?.[1];
          if (role) actors.add(role);
          const policy = item.match(/Policy\s*=\s*"([^"]+)"/i)?.[1];
          if (policy) actors.add(`policy:${policy}`);
        }
      }
    }
  }
  return [...actors].sort((a, b) => a.localeCompare(b));
}

function intersection(a: readonly string[], b: readonly string[]): string[] {
  const setB = new Set(b);
  return a.filter((x) => setB.has(x));
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function dedupeRels(rels: readonly DocumentationRelationship[]): DocumentationRelationship[] {
  const map = new Map<string, DocumentationRelationship>();
  for (const rel of rels) map.set(rel.id, rel);
  return [...map.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export type { GraphNode, GraphEdge };
export { isBusinessOrientedRelevance };
