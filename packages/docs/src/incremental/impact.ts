import {
  analyzeChangeImpact,
  type ProjectGraphSnapshot,
} from '@fssync/core';
import { isSharedInfrastructureNode } from '../features/graph-index.js';
import type { DocumentationSnapshot } from '../types.js';
import type {
  AffectedDocumentationScope,
  DocumentationChangeSet,
  InvalidationReason,
} from './types.js';

const SHARED_HELPER_PATH_RE =
  /\/(shared|common|utils?|helpers?)\/|validationhelper/i;

export interface BuildAffectedScopeOptions {
  readonly changeSet: DocumentationChangeSet;
  readonly previousSnapshot: DocumentationSnapshot;
  readonly previousGraph?: ProjectGraphSnapshot;
  readonly currentGraph?: ProjectGraphSnapshot;
  readonly maxImpactDepth?: number;
}

/**
 * Dependency-based documentation impact using existing semantic graph walks.
 * Does not traverse unrestricted import graphs (relation: semantic).
 * Shared infrastructure is expanded only when the shared node itself changed.
 */
export function buildAffectedDocumentationScope(
  options: BuildAffectedScopeOptions,
): AffectedDocumentationScope {
  const { changeSet, previousSnapshot } = options;
  const maxDepth = options.maxImpactDepth ?? 5;
  const filePaths = unique([
    ...changeSet.addedFiles,
    ...changeSet.modifiedFiles,
    ...changeSet.deletedFiles,
    ...changeSet.renames.flatMap((r) => [r.fromPath, r.toPath]),
  ]);

  const invalidations: Array<{
    id: string;
    kind: AffectedDocumentationScope['invalidations'][number]['kind'];
    reasons: InvalidationReason[];
  }> = [];
  const graphEntityIds = new Set<string>();
  const ruleIds = new Set<string>();
  const featureIds = new Set<string>();
  const evidenceIds = new Set<string>();
  const testIds = new Set<string>();
  const relationshipIds = new Set<string>();
  const unboundedReasons: string[] = [];

  const seedFiles = new Set(filePaths);

  // Direct evidence / rule / feature hits by file path
  for (const ev of previousSnapshot.evidence) {
    if (ev.file && pathAffected(ev.file, seedFiles, changeSet)) {
      evidenceIds.add(ev.id);
      invalidate(invalidations, ev.id, 'evidence', reasonsForFile(ev.file, changeSet));
      if (ev.graphNodeId) graphEntityIds.add(ev.graphNodeId);
    }
  }

  for (const rule of previousSnapshot.businessRules) {
    const ruleEvidence = previousSnapshot.evidence.filter((e) => rule.evidenceIds.includes(e.id));
    const hit = ruleEvidence.some((e) => e.file && pathAffected(e.file, seedFiles, changeSet));
    if (hit) {
      ruleIds.add(rule.id);
      invalidate(invalidations, rule.id, 'rule', ['dependency-impact', 'source-content-changed']);
      for (const fid of rule.featureIds) featureIds.add(fid);
    }
  }

  for (const feature of previousSnapshot.features) {
    const featureEvidenceFiles = previousSnapshot.evidence
      .filter((e) => feature.evidenceIds.includes(e.id) && e.file)
      .map((e) => e.file!);
    if (featureEvidenceFiles.some((f) => pathAffected(f, seedFiles, changeSet))) {
      featureIds.add(feature.id);
      invalidate(invalidations, feature.id, 'feature', ['dependency-impact']);
    }
  }

  for (const test of previousSnapshot.tests) {
    if (test.file && pathAffected(test.file, seedFiles, changeSet)) {
      testIds.add(test.id);
      invalidate(invalidations, test.id, 'test', ['source-content-changed']);
    }
  }

  // Shared helper path change → mark all features that reference that file / rules
  const sharedChanged = filePaths.filter((p) => SHARED_HELPER_PATH_RE.test(p));
  if (sharedChanged.length > 0) {
    for (const feature of previousSnapshot.features) {
      const usesSharedRule = previousSnapshot.businessRules.some(
        (r) =>
          (r.featureIds.includes(feature.id) || feature.businessRuleIds.includes(r.id)) &&
          r.evidenceIds.some((eid) => {
            const ev = previousSnapshot.evidence.find((e) => e.id === eid);
            return ev?.file !== undefined && sharedChanged.some((s) => pathsEqual(ev.file!, s));
          }),
      );
      const usesSharedRef = (feature.sharedDependencyRefs ?? []).some((ref) =>
        sharedChanged.some((s) => ref.includes(s) || pathsEqual(ref, s)),
      );
      if (usesSharedRule || usesSharedRef) {
        featureIds.add(feature.id);
        invalidate(invalidations, feature.id, 'feature', ['shared-helper-impact']);
      }
    }
  }

  const graph = options.currentGraph ?? options.previousGraph;
  let impactBounded = true;

  if (!graph) {
    if (filePaths.length > 0 || changeSet.changedOpenApi || changeSet.changedProjectConfig) {
      impactBounded = false;
      unboundedReasons.push('Required graph relationships are unavailable.');
    }
  } else {
    const nodesByFile = new Map<string, string[]>();
    for (const node of graph.nodes) {
      if (!node.filePath) continue;
      const key = normalizePath(node.filePath);
      const list = nodesByFile.get(key) ?? [];
      list.push(node.id);
      nodesByFile.set(key, list);
    }

    const seedNodeIds = new Set<string>();
    for (const file of filePaths) {
      for (const id of nodesByFile.get(normalizePath(file)) ?? []) {
        seedNodeIds.add(id);
        graphEntityIds.add(id);
      }
    }

    // Deleted entities: resolve via previous graph when current lacks them
    if (options.previousGraph && changeSet.deletedFiles.length > 0) {
      for (const file of changeSet.deletedFiles) {
        for (const node of options.previousGraph.nodes) {
          if (node.filePath && pathsEqual(node.filePath, file)) {
            seedNodeIds.add(node.id);
            graphEntityIds.add(node.id);
          }
        }
      }
    }

    for (const seedId of seedNodeIds) {
      const seedNode = graph.nodes.find((n) => n.id === seedId);
      const seedIsShared = seedNode ? isSharedInfrastructureNode(seedNode) : false;

      const impact = analyzeChangeImpact(graph, {
        nodeId: seedId,
        maxDepth,
        relation: 'semantic',
        limit: 200,
      });

      if (impact.pagination.truncated || impact.boundedByDepth) {
        impactBounded = false;
        unboundedReasons.push(
          `Impact walk for ${seedId} was truncated or depth-bounded; expanding conservatively.`,
        );
      }

      for (const hit of impact.impacted) {
        const node = graph.nodes.find((n) => n.id === hit.id);
        if (!node) continue;
        // Avoid expanding through unrelated shared infrastructure unless the shared node changed.
        if (!seedIsShared && isSharedInfrastructureNode(node)) {
          continue;
        }
        graphEntityIds.add(hit.id);
        invalidate(invalidations, hit.id, 'graph-entity', ['dependency-impact']);

        // Map dependents back to documentation records
        for (const ev of previousSnapshot.evidence) {
          if (ev.graphNodeId === hit.id || (ev.file && node.filePath && pathsEqual(ev.file, node.filePath))) {
            evidenceIds.add(ev.id);
            for (const rule of previousSnapshot.businessRules) {
              if (rule.evidenceIds.includes(ev.id)) {
                ruleIds.add(rule.id);
                for (const fid of rule.featureIds) featureIds.add(fid);
              }
            }
          }
        }
        for (const feature of previousSnapshot.features) {
          const anchors = feature.discoveryAnchorIds ?? [];
          const symbols = [
            ...(feature.frontendSymbolRefs ?? []),
            ...(feature.backendSymbolRefs ?? []),
          ];
          if (anchors.includes(hit.id) || symbols.includes(hit.id) || symbols.includes(hit.name)) {
            featureIds.add(feature.id);
          }
        }
      }
    }

    if (changeSet.changedOpenApi) {
      // OpenAPI may affect unknown consumers — conservative unbounded flag when consumers not indexed
      const apiNodes = graph.nodes.filter((n) => n.type === 'API_OPERATION');
      if (apiNodes.length === 0) {
        impactBounded = false;
        unboundedReasons.push('OpenAPI changed and API operation graph nodes are unavailable.');
      } else {
        for (const n of apiNodes) {
          graphEntityIds.add(n.id);
        }
        for (const feature of previousSnapshot.features) {
          if ((feature.apiOperations ?? []).length > 0) featureIds.add(feature.id);
        }
      }
    }
  }

  if (changeSet.changedProjectConfig || changeSet.changedAnalysisConfig || changeSet.changedAnalyzerVersions) {
    impactBounded = false;
    unboundedReasons.push('Configuration or analyzer compatibility change invalidates broad analysis scope.');
  }

  if (changeSet.changedFrameworkCompatibility) {
    impactBounded = false;
    unboundedReasons.push('Framework / analyzer compatibility changed.');
  }

  // Relationships touching invalidated endpoints
  for (const rel of previousSnapshot.relationships) {
    if (
      ruleIds.has(rel.fromId) ||
      ruleIds.has(rel.toId) ||
      featureIds.has(rel.fromId) ||
      featureIds.has(rel.toId) ||
      evidenceIds.has(rel.fromId) ||
      evidenceIds.has(rel.toId)
    ) {
      relationshipIds.add(rel.id);
      invalidate(invalidations, rel.id, 'relationship', ['dependency-impact']);
    }
  }

  return {
    graphEntityIds: [...graphEntityIds].sort(),
    ruleIds: [...ruleIds].sort(),
    featureIds: [...featureIds].sort(),
    evidenceIds: [...evidenceIds].sort(),
    testIds: [...testIds].sort(),
    relationshipIds: [...relationshipIds].sort(),
    filePaths: [...filePaths].sort(),
    invalidations: invalidations.sort((a, b) => a.id.localeCompare(b.id)),
    impactBounded,
    unboundedReasons: unique(unboundedReasons),
  };
}

function pathAffected(
  file: string,
  seedFiles: ReadonlySet<string>,
  changeSet: DocumentationChangeSet,
): boolean {
  if ([...seedFiles].some((s) => pathsEqual(s, file))) return true;
  return changeSet.renames.some(
    (r) => pathsEqual(r.fromPath, file) || pathsEqual(r.toPath, file),
  );
}

function reasonsForFile(file: string, changeSet: DocumentationChangeSet): InvalidationReason[] {
  if (changeSet.modifiedFiles.some((p) => pathsEqual(p, file))) return ['source-content-changed'];
  if (changeSet.addedFiles.some((p) => pathsEqual(p, file))) return ['source-file-added'];
  if (changeSet.deletedFiles.some((p) => pathsEqual(p, file))) return ['source-file-deleted'];
  if (changeSet.renames.some((r) => pathsEqual(r.fromPath, file) || pathsEqual(r.toPath, file))) {
    return ['source-file-renamed'];
  }
  return ['dependency-impact'];
}

function invalidate(
  list: Array<{
    id: string;
    kind: AffectedDocumentationScope['invalidations'][number]['kind'];
    reasons: InvalidationReason[];
  }>,
  id: string,
  kind: AffectedDocumentationScope['invalidations'][number]['kind'],
  reasons: readonly InvalidationReason[],
): void {
  const existing = list.find((x) => x.id === id && x.kind === kind);
  if (existing) {
    const merged = unique([...existing.reasons, ...reasons]) as InvalidationReason[];
    const idx = list.indexOf(existing);
    list[idx] = { id, kind, reasons: merged };
    return;
  }
  list.push({ id, kind, reasons: [...reasons] });
}

function pathsEqual(a: string, b: string): boolean {
  return normalizePath(a) === normalizePath(b);
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}
