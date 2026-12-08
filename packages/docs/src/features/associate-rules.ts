import type {
  BusinessRuleRecord,
  DocumentationDiagnostic,
  EvidenceReference,
  FeatureMembershipKind,
  FeatureRecord,
  ObservationInventoryReconciliation,
  RuleFeatureAssociation,
  SourceSpanRef,
} from '../types.js';
import { isSharedInfrastructureNode, type IndexedGraph } from './graph-index.js';

export interface OwnerSpan {
  readonly nodeId: string;
  readonly file: string;
  readonly symbolName: string;
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}

export interface FeatureMemberIndex {
  readonly featureId: string;
  readonly memberNodeIds: ReadonlySet<string>;
  readonly memberFiles: ReadonlySet<string>;
  readonly ownerSpans: readonly OwnerSpan[];
  readonly parentFeatureId?: string;
  readonly groupKey?: string;
}

export interface AssociationProvenance {
  readonly strategy:
    | 'graph-node'
    | 'symbol-unique'
    | 'span-owner'
    | 'semantic-endpoint'
    | 'shared-helper'
    | 'file-fallback'
    | 'unassigned';
  readonly detail: string;
}

/**
 * Associate rules to features using the F9.4 evidence hierarchy.
 * File-level proximity is never proof of direct membership.
 * Multi-candidate file-only matches collapse to a single ambiguous/unassigned record
 * (avoidable fan-out edges are not emitted).
 */
export function associateRulesToFeatures(input: {
  readonly rules: readonly BusinessRuleRecord[];
  readonly evidence: readonly EvidenceReference[];
  readonly features: readonly FeatureRecord[];
  readonly memberIndex: readonly FeatureMemberIndex[];
  readonly graph: IndexedGraph;
}): {
  readonly associations: RuleFeatureAssociation[];
  readonly rulesWithFeatures: BusinessRuleRecord[];
  readonly inventory: ObservationInventoryReconciliation;
  readonly diagnostics: DocumentationDiagnostic[];
  readonly provenanceByRuleId: ReadonlyMap<string, AssociationProvenance>;
} {
  const evidenceById = new Map(input.evidence.map((e) => [e.id, e]));
  const associations: RuleFeatureAssociation[] = [];
  const updatedRules: BusinessRuleRecord[] = [];
  const diagnostics: DocumentationDiagnostic[] = [];
  const provenanceByRuleId = new Map<string, AssociationProvenance>();

  for (const rule of input.rules) {
    const ranked = new Map<
      string,
      { membership: FeatureMembershipKind; evidenceIds: string[]; note?: string; rank: number; strategy: AssociationProvenance['strategy'] }
    >();

    for (const eid of rule.evidenceIds) {
      const ev = evidenceById.get(eid);
      if (!ev) continue;
      const hits = matchEvidenceHierarchy(ev, input.memberIndex, input.graph);
      for (const hit of hits) {
        const prev = ranked.get(hit.featureId);
        if (!prev || hit.rank > prev.rank) {
          ranked.set(hit.featureId, {
            membership: hit.membership,
            evidenceIds: [eid],
            note: hit.note,
            rank: hit.rank,
            strategy: hit.strategy,
          });
        } else if (hit.rank === prev.rank) {
          prev.evidenceIds.push(eid);
        }
      }
    }

    if (ranked.size === 0) {
      associations.push({
        ruleId: rule.id,
        featureId: null,
        membership: 'unassigned',
        evidenceIds: [...rule.evidenceIds],
        note: 'No source-backed feature membership found.',
      });
      provenanceByRuleId.set(rule.id, { strategy: 'unassigned', detail: 'No hierarchical match.' });
      updatedRules.push({ ...rule, featureIds: [] });
      continue;
    }

    const bestRank = Math.max(...[...ranked.values()].map((v) => v.rank));
    const best = [...ranked.entries()].filter(([, v]) => v.rank === bestRank);

    // File-fallback (rank 1): never claim direct membership from file co-location alone.
    if (bestRank <= 1 && best.length > 1) {
      const candidateIds = best.map(([id]) => id).sort((a, b) => a.localeCompare(b));
      const related = areFeaturesRelated(candidateIds, input.memberIndex, input.features);

      // Related features (same group/parent): legitimate shared observation — not file fan-out.
      if (related) {
        for (const [fid, m] of best) {
          associations.push({
            ruleId: rule.id,
            featureId: fid,
            membership: 'shared',
            evidenceIds: unique(m.evidenceIds),
            note:
              m.note ??
              'Shared file-level observation across related features (not direct membership).',
          });
        }
        provenanceByRuleId.set(rule.id, {
          strategy: 'file-fallback',
          detail: `Shared across ${candidateIds.length} related features via file-level evidence.`,
        });
        updatedRules.push({ ...rule, featureIds: candidateIds });
        continue;
      }

      // Small unrelated candidate sets: keep ambiguous edges with feature ids for discoverability.
      if (candidateIds.length <= 4) {
        for (const [fid, m] of best) {
          associations.push({
            ruleId: rule.id,
            featureId: fid,
            membership: 'ambiguous',
            evidenceIds: unique(m.evidenceIds),
            note: m.note ?? 'File-level ambiguity across features; not auto-resolved.',
          });
        }
        diagnostics.push({
          code: 'AMBIGUOUS_FILE_OWNERSHIP',
          severity: 'warning',
          message: `Rule ${rule.id} has file-level ambiguity across ${candidateIds.length} features.`,
          relatedIds: [rule.id, ...candidateIds],
        });
        provenanceByRuleId.set(rule.id, {
          strategy: 'file-fallback',
          detail: `Preserved ambiguity across ${candidateIds.length} file-level candidates.`,
        });
        updatedRules.push({ ...rule, featureIds: candidateIds });
        continue;
      }

      // Large unrelated fan-in: collapse to one ambiguous record without claiming membership.
      associations.push({
        ruleId: rule.id,
        featureId: null,
        membership: 'ambiguous',
        evidenceIds: unique(best.flatMap(([, v]) => v.evidenceIds)),
        note: `File-level fallback matched ${candidateIds.length} features without unique owner; candidates=${candidateIds.join(',')}`,
      });
      diagnostics.push({
        code: 'AMBIGUOUS_FILE_OWNERSHIP',
        severity: 'warning',
        message: `Rule ${rule.id} has file-level ambiguity across ${candidateIds.length} features; no direct membership assigned.`,
        relatedIds: [rule.id, ...candidateIds.slice(0, 8)],
      });
      provenanceByRuleId.set(rule.id, {
        strategy: 'file-fallback',
        detail: `Collapsed ${candidateIds.length} file-level candidates into one ambiguous record.`,
      });
      updatedRules.push({ ...rule, featureIds: [] });
      continue;
    }

    // Equivalent precise evidence across multiple features → preserve ambiguity (one edge each only when related shared helper or genuine multi-feature).
    if (best.length > 1) {
      const featureIds = best.map(([id]) => id).sort((a, b) => a.localeCompare(b));
      const related = areFeaturesRelated(featureIds, input.memberIndex, input.features);
      const strategy = best[0]![1].strategy;

      if (strategy === 'shared-helper' || (related && strategy === 'span-owner' && bestRank < 4)) {
        for (const [fid, m] of best) {
          associations.push({
            ruleId: rule.id,
            featureId: fid,
            membership: 'shared',
            evidenceIds: unique(m.evidenceIds),
            note: m.note ?? 'Shared across related features.',
          });
        }
        provenanceByRuleId.set(rule.id, {
          strategy: 'shared-helper',
          detail: `Shared association to ${featureIds.length} features.`,
        });
        updatedRules.push({ ...rule, featureIds });
        continue;
      }

      // Genuine multi-feature ambiguity at equal precise rank: one edge per candidate, marked ambiguous.
      for (const [fid, m] of best) {
        associations.push({
          ruleId: rule.id,
          featureId: fid,
          membership: 'ambiguous',
          evidenceIds: unique(m.evidenceIds),
          note: m.note ?? 'Equivalent evidence across multiple features; not auto-resolved.',
        });
      }
      provenanceByRuleId.set(rule.id, {
        strategy: best[0]![1].strategy,
        detail: `Preserved ambiguity across ${featureIds.length} equal-rank candidates.`,
      });
      updatedRules.push({ ...rule, featureIds });
      continue;
    }

    const [fid, m] = best[0]!;
    associations.push({
      ruleId: rule.id,
      featureId: fid,
      membership: m.membership,
      evidenceIds: unique(m.evidenceIds),
      note: m.note,
    });
    provenanceByRuleId.set(rule.id, { strategy: m.strategy, detail: m.note ?? m.strategy });
    updatedRules.push({ ...rule, featureIds: [fid] });
  }

  const inventory = reconcileInventory(input.rules, updatedRules, associations);
  return {
    associations: associations.sort(
      (a, b) => a.ruleId.localeCompare(b.ruleId) || (a.featureId ?? '').localeCompare(b.featureId ?? ''),
    ),
    rulesWithFeatures: updatedRules.sort((a, b) => a.id.localeCompare(b.id)),
    inventory,
    diagnostics,
    provenanceByRuleId,
  };
}

/**
 * Evidence hierarchy ranks (higher wins):
 * 5 graph-node, 4 span-owner unique, 3 symbol-unique, 2 semantic-endpoint,
 * 1.5 shared-helper, 1 file-fallback.
 */
function matchEvidenceHierarchy(
  ev: EvidenceReference,
  memberIndex: readonly FeatureMemberIndex[],
  graph: IndexedGraph,
): Array<{
  featureId: string;
  membership: FeatureMembershipKind;
  note?: string;
  rank: number;
  strategy: AssociationProvenance['strategy'];
}> {
  const hits: Array<{
    featureId: string;
    membership: FeatureMembershipKind;
    note?: string;
    rank: number;
    strategy: AssociationProvenance['strategy'];
  }> = [];

  // 1. Exact graph node
  if (ev.graphNodeId) {
    for (const idx of memberIndex) {
      if (idx.memberNodeIds.has(ev.graphNodeId)) {
        hits.push({
          featureId: idx.featureId,
          membership: 'direct',
          note: 'Exact graphNodeId in feature members.',
          rank: 5,
          strategy: 'graph-node',
        });
      }
    }
    if (hits.length > 0) return hits;
  }

  // 2–4. Span containment within uniquely resolved owner
  if (ev.file && ev.span) {
    const owners = findOwningSpans(ev.file, ev.span, memberIndex);
    if (owners.length === 1) {
      return [
        {
          featureId: owners[0]!.featureId,
          membership: 'direct',
          note: `Span contained in unique owner ${owners[0]!.owner.symbolName} (${owners[0]!.owner.nodeId}).`,
          rank: 4,
          strategy: 'span-owner',
        },
      ];
    }
    if (owners.length > 1) {
      // Narrowest owner(s) by span size
      const scored = owners
        .map((o) => ({
          ...o,
          size: Math.max(1, o.owner.endLine - o.owner.startLine + 1),
        }))
        .sort((a, b) => a.size - b.size || a.featureId.localeCompare(b.featureId));
      const narrowest = scored[0]!.size;
      const top = scored.filter((o) => o.size === narrowest);
      if (top.length === 1) {
        return [
          {
            featureId: top[0]!.featureId,
            membership: 'direct',
            note: `Span contained in narrowest unique owner ${top[0]!.owner.symbolName}.`,
            rank: 4,
            strategy: 'span-owner',
          },
        ];
      }
      return top.map((o) => ({
        featureId: o.featureId,
        membership: 'ambiguous' as const,
        note: `Span overlaps multiple equal-narrow owners including ${o.owner.symbolName}.`,
        rank: 4,
        strategy: 'span-owner' as const,
      }));
    }
  }

  // 3. Exact / fuzzy symbol name among feature members
  if (ev.symbolName) {
    const symbolHits: typeof hits = [];
    const needle = simplifySymbol(ev.symbolName);
    for (const idx of memberIndex) {
      for (const nodeId of idx.memberNodeIds) {
        const node = graph.nodesById.get(nodeId);
        if (!node) continue;
        const candidate = simplifySymbol(node.name);
        const match =
          node.name === ev.symbolName ||
          node.name.endsWith(`.${ev.symbolName}`) ||
          candidate === needle ||
          candidate.endsWith(`.${needle}`) ||
          (needle.length > 3 && candidate.includes(needle)) ||
          (candidate.length > 3 && needle.includes(candidate));
        if (!match) continue;
        const shared = isSharedInfrastructureNode(node) || looksLikeSharedHelper(ev.symbolName, node.name);
        symbolHits.push({
          featureId: idx.featureId,
          membership: shared ? 'shared' : 'indirect',
          note: shared
            ? `Symbol ${ev.symbolName} is shared helper/infrastructure used by feature.`
            : `Symbol name match for ${ev.symbolName} → ${node.name}.`,
          rank: shared ? 1.5 : 3,
          strategy: shared ? 'shared-helper' : 'symbol-unique',
        });
        break;
      }
      // Also match ownerSpans symbol names (endpoints) even when not identical to evidence owner
      if (!symbolHits.some((h) => h.featureId === idx.featureId)) {
        for (const owner of idx.ownerSpans) {
          const ownerNeedle = simplifySymbol(owner.symbolName);
          if (
            ownerNeedle &&
            needle &&
            (ownerNeedle.includes(needle) || needle.includes(ownerNeedle)) &&
            !looksLikeSharedHelper(ev.symbolName, owner.symbolName)
          ) {
            symbolHits.push({
              featureId: idx.featureId,
              membership: 'indirect',
              note: `Evidence symbol relates to owner ${owner.symbolName}.`,
              rank: 3,
              strategy: 'symbol-unique',
            });
            break;
          }
        }
      }
    }
    const byFeature = unique(symbolHits.map((h) => h.featureId));
    if (byFeature.length === 1) return symbolHits.filter((h) => h.featureId === byFeature[0]);
    if (symbolHits.every((h) => h.strategy === 'shared-helper')) return symbolHits;
    if (byFeature.length > 1 && symbolHits.some((h) => h.rank >= 3)) {
      // Non-unique symbol across features — do not claim unique; fall through
    } else if (symbolHits.length > 0 && byFeature.length === 1) {
      return symbolHits;
    }
  }

  // 5. Semantic: endpoint node in same file whose span uniquely owns evidence
  if (ev.file && ev.span) {
    const endpointHits: typeof hits = [];
    for (const idx of memberIndex) {
      for (const owner of idx.ownerSpans) {
        if (normalizeFile(owner.file) !== normalizeFile(ev.file)) continue;
        if (!spanContains(owner, ev.span)) continue;
        const node = graph.nodesById.get(owner.nodeId);
        if (node && (metaRoleEndpoint(node) || node.type === 'API_OPERATION')) {
          endpointHits.push({
            featureId: idx.featureId,
            membership: 'direct',
            note: `Semantic endpoint/handler ownership via ${owner.symbolName}.`,
            rank: 2,
            strategy: 'semantic-endpoint',
          });
        }
      }
    }
    if (endpointHits.length === 1) return endpointHits;
    if (endpointHits.length > 1) {
      return endpointHits.map((h) => ({ ...h, membership: 'ambiguous' as const, rank: 2 }));
    }
  }

  // 6–7. File-level fallback — lowest rank; caller collapses multi-hits.
  // Prefer features that already own symbols/spans in this file; skip pure membership noise
  // when stronger file-local owners exist (avoids broad unrelated fan-in).
  if (ev.file) {
    const file = normalizeFile(ev.file);
    const withOwner: typeof hits = [];
    const membershipOnly: typeof hits = [];
    for (const idx of memberIndex) {
      if (!idx.memberFiles.has(file)) continue;
      const hasOwnerInFile = idx.ownerSpans.some((o) => normalizeFile(o.file) === file);
      const hit = {
        featureId: idx.featureId,
        membership: 'ambiguous' as const,
        note: hasOwnerInFile
          ? 'File-level fallback (feature has owners in file; span unresolved).'
          : 'File-level fallback only — not direct membership.',
        rank: 1,
        strategy: 'file-fallback' as const,
      };
      if (hasOwnerInFile) withOwner.push(hit);
      else membershipOnly.push(hit);
    }
    hits.push(...(withOwner.length > 0 ? withOwner : membershipOnly));
  }

  return hits;
}

function findOwningSpans(
  file: string,
  span: SourceSpanRef,
  memberIndex: readonly FeatureMemberIndex[],
): Array<{ featureId: string; owner: OwnerSpan }> {
  const norm = normalizeFile(file);
  const out: Array<{ featureId: string; owner: OwnerSpan }> = [];
  for (const idx of memberIndex) {
    for (const owner of idx.ownerSpans) {
      if (normalizeFile(owner.file) !== norm) continue;
      if (spanContains(owner, span)) {
        out.push({ featureId: idx.featureId, owner });
      }
    }
  }
  return out;
}

function spanContains(owner: OwnerSpan, span: SourceSpanRef): boolean {
  if (span.startLine < owner.startLine || span.endLine > owner.endLine) return false;
  if (span.startLine === owner.startLine && span.startColumn < owner.startColumn) return false;
  if (span.endLine === owner.endLine && span.endColumn > owner.endColumn) return false;
  return true;
}

function metaRoleEndpoint(node: { metadata?: Readonly<Record<string, unknown>>; type?: string }): boolean {
  const role = node.metadata?.role;
  return role === 'endpoint';
}

function areFeaturesRelated(
  featureIds: readonly string[],
  memberIndex: readonly FeatureMemberIndex[],
  features: readonly FeatureRecord[],
): boolean {
  if (featureIds.length <= 1) return true;
  const byId = new Map(features.map((f) => [f.id, f]));
  const parents = new Set(
    featureIds.map((id) => byId.get(id)?.parentFeatureId).filter((p): p is string => Boolean(p)),
  );
  if (parents.size === 1 && featureIds.every((id) => byId.get(id)?.parentFeatureId === [...parents][0])) {
    return true;
  }
  const groups = new Set(
    featureIds
      .map((id) => memberIndex.find((m) => m.featureId === id)?.groupKey)
      .filter((g): g is string => Boolean(g)),
  );
  return groups.size === 1;
}

function reconcileInventory(
  inputRules: readonly BusinessRuleRecord[],
  outputRules: readonly BusinessRuleRecord[],
  associations: readonly RuleFeatureAssociation[],
): ObservationInventoryReconciliation {
  const inputIds = new Set(inputRules.map((r) => r.id));
  const outputIds = new Set(outputRules.map((r) => r.id));
  const missingRuleIds = [...inputIds].filter((id) => !outputIds.has(id)).sort();
  const extraRuleIds = [...outputIds].filter((id) => !inputIds.has(id)).sort();

  // Mutually exclusive rule partitions (one bucket per rule id).
  const assigned = new Set<string>();
  const ambiguousOnly = new Set<string>();
  const unassigned = new Set<string>();
  const byRule = new Map<string, FeatureMembershipKind[]>();
  for (const a of associations) {
    const list = byRule.get(a.ruleId) ?? [];
    list.push(a.membership);
    byRule.set(a.ruleId, list);
  }
  for (const rule of outputRules) {
    const memberships = byRule.get(rule.id) ?? [];
    const hasAssigned = memberships.some(
      (m) => m === 'direct' || m === 'indirect' || m === 'shared',
    );
    const hasAmbiguousWithFeature = associations.some(
      (a) => a.ruleId === rule.id && a.membership === 'ambiguous' && Boolean(a.featureId),
    );
    const hasUnassignedOrCollapsed = memberships.some((m) => m === 'unassigned') ||
      associations.some((a) => a.ruleId === rule.id && a.membership === 'ambiguous' && !a.featureId);
    if (hasAssigned) assigned.add(rule.id);
    else if (hasAmbiguousWithFeature) ambiguousOnly.add(rule.id);
    else if (hasUnassignedOrCollapsed || memberships.length === 0) unassigned.add(rule.id);
    else unassigned.add(rule.id);
  }

  const partitionSum = assigned.size + ambiguousOnly.size + unassigned.size;
  return {
    inputRuleCount: inputRules.length,
    outputRuleCount: outputRules.length,
    assignedRuleCount: assigned.size,
    unassignedRuleCount: unassigned.size,
    ambiguousOnlyRuleCount: ambiguousOnly.size,
    sharedAssociationCount: associations.filter((a) => a.membership === 'shared').length,
    ambiguousAssociationCount: associations.filter((a) => a.membership === 'ambiguous').length,
    associationCount: associations.filter((a) => a.featureId).length,
    missingRuleIds,
    extraRuleIds,
    partitionSum,
    reconciled:
      missingRuleIds.length === 0 &&
      extraRuleIds.length === 0 &&
      outputRules.length === inputRules.length &&
      partitionSum === outputRules.length,
  };
}

function normalizeFile(file: string): string {
  return file.replace(/\\/g, '/').replace(/^\.\//, '');
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

export function filesForMembers(
  graph: IndexedGraph,
  memberNodeIds: readonly string[],
): Set<string> {
  const files = new Set<string>();
  for (const id of memberNodeIds) {
    const node = graph.nodesById.get(id);
    if (node?.filePath) files.add(normalizeFile(node.filePath));
  }
  return files;
}

export function buildOwnerSpans(
  graph: IndexedGraph,
  memberNodeIds: readonly string[],
  symbolSpans?: readonly {
    readonly nodeId: string;
    readonly file: string;
    readonly line: number;
    readonly column: number;
    readonly endLine: number;
    readonly endColumn: number;
  }[],
): OwnerSpan[] {
  const spanByNode = new Map((symbolSpans ?? []).map((s) => [s.nodeId, s]));
  const memberSet = new Set(memberNodeIds);

  // Collect file-global peers (all locatable nodes in the same files as members)
  // so multi-handler end lines are split correctly even when a feature only owns one.
  const memberFiles = new Set<string>();
  for (const id of memberNodeIds) {
    const node = graph.nodesById.get(id);
    if (node?.filePath) memberFiles.add(normalizeFile(node.filePath));
  }

  const provisional: OwnerSpan[] = [];
  for (const node of graph.nodesById.values()) {
    if (!node.filePath) continue;
    const file = normalizeFile(node.filePath);
    if (!memberFiles.has(file)) continue;
    // Prefer declaration-like peers for span splitting (endpoints/components/functions).
    const role = node.metadata?.role;
    const isPeer =
      memberSet.has(node.id) ||
      role === 'endpoint' ||
      node.type === 'REACT_COMPONENT' ||
      node.type === 'REACT_HOOK' ||
      node.type === 'FUNCTION' ||
      node.type === 'API_OPERATION';
    if (!isPeer) continue;
    const known = spanByNode.get(node.id);
    if (known) {
      provisional.push({
        nodeId: node.id,
        file: normalizeFile(known.file),
        symbolName: node.name,
        startLine: known.line,
        startColumn: known.column,
        endLine: known.endLine,
        endColumn: known.endColumn,
      });
      continue;
    }
    if (node.location) {
      provisional.push({
        nodeId: node.id,
        file,
        symbolName: node.name,
        startLine: node.location.line,
        startColumn: node.location.column,
        endLine: node.location.line,
        endColumn: node.location.column + Math.max(1, node.name.length),
      });
    }
  }

  // Infer end lines using file-global peers, then keep only member-owned spans.
  const byFile = new Map<string, OwnerSpan[]>();
  for (const span of provisional) {
    const list = byFile.get(span.file) ?? [];
    list.push(span);
    byFile.set(span.file, list);
  }
  const out: OwnerSpan[] = [];
  for (const [, spans] of [...byFile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const sorted = [...spans].sort(
      (a, b) => a.startLine - b.startLine || a.startColumn - b.startColumn || a.nodeId.localeCompare(b.nodeId),
    );
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i]!;
      if (!memberSet.has(cur.nodeId)) continue;
      const next = sorted[i + 1];
      const hasFullSpan = (symbolSpans ?? []).some(
        (s) => s.nodeId === cur.nodeId && s.endLine > s.line,
      );
      if (hasFullSpan) {
        out.push(cur);
        continue;
      }
      // Cap lonely trailing owners — avoids absorbing later helpers into last endpoint.
      const endLine = next ? Math.max(cur.startLine, next.startLine - 1) : cur.startLine + 80;
      out.push({
        ...cur,
        endLine,
        endColumn: next ? 1 : 999,
      });
    }
  }
  return out.sort((a, b) => a.nodeId.localeCompare(b.nodeId));
}

function simplifySymbol(value: string): string {
  const noSig = value.split('(')[0] ?? value;
  const parts = noSig.split(/[.\s]+/).filter(Boolean);
  return (parts[parts.length - 1] ?? noSig).toLowerCase();
}

function looksLikeSharedHelper(evidenceSymbol: string, nodeName: string): boolean {
  const e = evidenceSymbol.toLowerCase();
  const n = nodeName.toLowerCase();
  if (/read|parse|helper|util|normalize|validate|map|to\w+dto|cantouch|decide/.test(e)) return true;
  if (/auth|shared|common|policy|editorial/.test(n) || /policy|editorial/.test(e)) return true;
  return false;
}
