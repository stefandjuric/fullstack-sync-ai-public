import type { EdgeType } from '@fssync/core';
import type {
  CompactOperation,
  CompactSymbolTuple,
  CompactTaskContextEnvelope,
  ContextDiagnostic,
  ContextNode,
  ContextPathEdge,
  ContextPathNode,
  ContextRelationship,
  EnvelopeIntegrityResult,
  ResolvedProvenance,
  TaskContextEnvelope,
} from './types.js';

/** Reconstructs the redacted evidence strings referenced by one relationship. */
export function resolveRelationshipEvidence(
  envelope: TaskContextEnvelope,
  relationship: ContextRelationship,
): string[] {
  return relationship.evidenceIds.map((id) => {
    const value = envelope.evidence[id];
    if (value === undefined) {
      throw new Error(`Dangling evidence reference "${id}" on relationship "${relationship.id}".`);
    }
    return value;
  });
}

/** Reconstructs full node IDs and evidence strings for one normalized relationship. */
export function resolveRelationship(
  envelope: TaskContextEnvelope,
  relationship: ContextRelationship,
): ContextPathEdge {
  const nodesByRef = new Map(envelope.nodes.map((node) => [node.ref, node]));
  const source = nodesByRef.get(relationship.sourceRef);
  if (!source) {
    throw new Error(
      `Dangling sourceRef "${relationship.sourceRef}" on relationship "${relationship.id}".`,
    );
  }
  const target = nodesByRef.get(relationship.targetRef);
  if (!target) {
    throw new Error(
      `Dangling targetRef "${relationship.targetRef}" on relationship "${relationship.id}".`,
    );
  }
  return {
    id: relationship.id,
    source: source.id,
    target: target.id,
    type: relationship.type,
    evidence: resolveRelationshipEvidence(envelope, relationship),
  };
}

/** Reconstructs the redacted classification evidence strings referenced by one diagnostic. */
export function resolveDiagnosticEvidence(
  envelope: TaskContextEnvelope,
  diagnostic: ContextDiagnostic,
): string[] {
  return diagnostic.classificationEvidenceIds.map((id) => {
    const value = envelope.evidence[id];
    if (value === undefined) {
      throw new Error(
        `Dangling evidence reference "${id}" on diagnostic ${diagnostic.file}:${diagnostic.line}.`,
      );
    }
    return value;
  });
}

/**
 * Reconstructs full node paths, edges, and evidence strings for one context node
 * from the normalized `nodes`, `relationships`, and `evidence` tables.
 */
export function resolveNodeProvenance(
  envelope: TaskContextEnvelope,
  node: ContextNode,
): ResolvedProvenance[] {
  const nodesByRef = new Map(envelope.nodes.map((item) => [item.ref, item]));
  const relsById = new Map(envelope.relationships.map((item) => [item.id, item]));

  return node.provenance.map((entry) => {
    const seedNode = nodesByRef.get(entry.seedRef);
    if (!seedNode) {
      throw new Error(`Dangling seedRef "${entry.seedRef}" in provenance of "${node.id}".`);
    }
    const path: ContextPathNode[] = [{ id: seedNode.id, type: seedNode.type, name: seedNode.name }];
    const edges: ContextPathEdge[] = [];
    let cursorRef = entry.seedRef;

    for (const relId of entry.relationshipIds) {
      const rel = relsById.get(relId);
      if (!rel) {
        throw new Error(`Dangling relationshipId "${relId}" in provenance of "${node.id}".`);
      }
      const expectedFromRef = entry.direction === 'dependents' ? rel.sourceRef : rel.targetRef;
      const nextRef = entry.direction === 'dependents' ? rel.targetRef : rel.sourceRef;
      if (expectedFromRef !== cursorRef) {
        throw new Error(
          `Broken provenance chain for "${node.id}": expected step from "${cursorRef}", got "${expectedFromRef}" via "${relId}".`,
        );
      }
      const sourceNode = nodesByRef.get(rel.sourceRef);
      const targetNode = nodesByRef.get(rel.targetRef);
      const nextNode = nodesByRef.get(nextRef);
      if (!sourceNode || !targetNode || !nextNode) {
        throw new Error(`Dangling path node ref via "${relId}" in "${node.id}".`);
      }
      edges.push({
        id: rel.id,
        source: sourceNode.id,
        target: targetNode.id,
        type: rel.type,
        evidence: resolveRelationshipEvidence(envelope, rel),
      });
      path.push({ id: nextNode.id, type: nextNode.type, name: nextNode.name });
      cursorRef = nextRef;
    }

    if (cursorRef !== node.ref) {
      throw new Error(
        `Provenance chain for "${node.id}" ended at "${cursorRef}" instead of "${node.ref}".`,
      );
    }

    return {
      seedId: seedNode.id,
      direction: entry.direction,
      distance: entry.distance,
      path,
      edges,
    };
  });
}

/**
 * Verifies referential integrity, path continuity, zero orphaned evidence/relationships,
 * and exact serialized character accounting on a v2.0.0 task context envelope.
 */
export function validateEnvelopeIntegrity(envelope: TaskContextEnvelope): EnvelopeIntegrityResult {
  const errors: string[] = [];
  const nodeIds = new Set<string>();
  const nodeByRef = new Map<string, ContextNode>();
  for (const node of envelope.nodes) {
    if (nodeIds.has(node.id)) {
      errors.push(`Duplicate node id "${node.id}".`);
    }
    if (nodeByRef.has(node.ref)) {
      errors.push(`Duplicate node ref "${node.ref}".`);
    }
    nodeIds.add(node.id);
    nodeByRef.set(node.ref, node);
  }

  const relById = new Map(envelope.relationships.map((rel) => [rel.id, rel]));
  const referencedRelIds = new Set<string>();
  const referencedEvidenceIds = new Set<string>();

  for (const rel of envelope.relationships) {
    if (!nodeByRef.has(rel.sourceRef)) {
      errors.push(`Relationship "${rel.id}" references missing sourceRef "${rel.sourceRef}".`);
    }
    if (!nodeByRef.has(rel.targetRef)) {
      errors.push(`Relationship "${rel.id}" references missing targetRef "${rel.targetRef}".`);
    }
    for (const evId of rel.evidenceIds) {
      if (envelope.evidence[evId] === undefined) {
        errors.push(`Relationship "${rel.id}" references missing evidence "${evId}".`);
      } else {
        referencedEvidenceIds.add(evId);
      }
    }
  }

  for (const node of envelope.nodes) {
    if (node.role === 'retrieved' && node.provenance.length === 0) {
      errors.push(`Retrieved node "${node.id}" has no provenance.`);
    }
    for (const prov of node.provenance) {
      if (!nodeByRef.has(prov.seedRef)) {
        errors.push(`Node "${node.id}" provenance references missing seedRef "${prov.seedRef}".`);
        continue;
      }
      let cursorRef = prov.seedRef;
      for (const relId of prov.relationshipIds) {
        referencedRelIds.add(relId);
        const rel = relById.get(relId);
        if (!rel) {
          errors.push(`Node "${node.id}" provenance references missing relationship "${relId}".`);
          break;
        }
        const expectedFromRef = prov.direction === 'dependents' ? rel.sourceRef : rel.targetRef;
        const nextRef = prov.direction === 'dependents' ? rel.targetRef : rel.sourceRef;
        if (expectedFromRef !== cursorRef) {
          errors.push(
            `Node "${node.id}" provenance discontinuity at "${relId}": expected "${cursorRef}", got "${expectedFromRef}".`,
          );
          break;
        }
        cursorRef = nextRef;
      }
      if (cursorRef !== node.ref) {
        errors.push(`Node "${node.id}" provenance chain ended at "${cursorRef}".`);
      }
    }
  }

  for (const rel of envelope.relationships) {
    if (!referencedRelIds.has(rel.id)) {
      errors.push(`Orphaned relationship "${rel.id}" is not referenced by any node provenance.`);
    }
  }

  for (const diag of envelope.diagnostics) {
    if (diag.ownerNodeId !== null && !nodeIds.has(diag.ownerNodeId)) {
      errors.push(
        `Diagnostic ${diag.file}:${diag.line} references missing ownerNodeId "${diag.ownerNodeId}".`,
      );
    }
    for (const evId of diag.classificationEvidenceIds) {
      if (envelope.evidence[evId] === undefined) {
        errors.push(`Diagnostic ${diag.file}:${diag.line} references missing evidence "${evId}".`);
      } else {
        referencedEvidenceIds.add(evId);
      }
    }
  }

  for (const op of envelope.operations) {
    const opId = `operation:${op.method} ${op.path}`;
    if (!nodeIds.has(opId)) {
      errors.push(`Operation "${op.method} ${op.path}" has no matching node "${opId}".`);
    }
  }

  for (const evId of Object.keys(envelope.evidence)) {
    if (!referencedEvidenceIds.has(evId)) {
      errors.push(`Orphaned evidence entry "${evId}" is not referenced by any retained item.`);
    }
  }

  const serialized = JSON.stringify(envelope);
  if (envelope.retrieval.serializedCharacters !== serialized.length) {
    errors.push(
      `serializedCharacters (${envelope.retrieval.serializedCharacters}) does not match actual JSON length (${serialized.length}).`,
    );
  }
  if (serialized.length > envelope.retrieval.characterBudget) {
    errors.push(
      `Serialized length (${serialized.length}) exceeds characterBudget (${envelope.retrieval.characterBudget}).`,
    );
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Reconstructs the canonical graph node ID for a symbol tuple in a compact task context envelope.
 */
export function reconstructCompactNodeId(
  file: string | undefined,
  symbol: CompactSymbolTuple,
): string {
  const [ref, name, kind, , loc, explicitId] = symbol;
  if (explicitId !== undefined) {
    if (explicitId.startsWith(':') && kind === 'call' && file && loc) {
      const start = loc.split('-')[0]!;
      const spaceIdx = name.indexOf(' ');
      const srcMethod = spaceIdx > 0 ? name.slice(0, spaceIdx) : '';
      const srcPath = spaceIdx > 0 ? name.slice(spaceIdx + 1) : name;
      if (explicitId.startsWith(':=:')) {
        const rest = explicitId.slice(3);
        return `call:${file}:${start}:${name}:${rest}:${srcMethod}:${srcPath}`;
      }
      if (explicitId.endsWith(':=')) {
        const middle = explicitId.slice(1, -2);
        return `call:${file}:${start}:${middle}:${srcMethod}:${srcPath}`;
      }
      return `call:${file}:${start}${explicitId}`;
    }
    return explicitId;
  }
  if (kind === 'mod' && file) return `module:${file}`;
  if (file && loc) {
    const start = loc.split('-')[0]!;
    const prefix =
      kind === 'fn' ? 'function' : kind === 'hook' ? 'hook' : kind === 'cmp' ? 'component' : null;
    if (prefix) return `${prefix}:${file}:${start}:${name}`;
  }
  return ref;
}

/**
 * Reconstructs the canonical graph node ID for a compact operation entry.
 */
export function reconstructCompactOperationNodeId(op: CompactOperation): string {
  return op.nodeId ?? `operation:${op.method} ${op.path}`;
}

/**
 * Expands grouped compact adjacency edges back into directed static graph edges (`sourceRef -> targetRef`).
 */
export function expandCompactEdges(
  envelope: CompactTaskContextEnvelope,
): { sourceRef: string; targetRef: string; type: EdgeType }[] {
  const result: { sourceRef: string; targetRef: string; type: EdgeType }[] = [];
  for (const [edgeType, byTarget] of Object.entries(envelope.edges) as [
    EdgeType,
    Record<string, string[]>,
  ][]) {
    if (!byTarget) continue;
    for (const [targetRef, sourceRefs] of Object.entries(byTarget)) {
      for (const sourceRef of sourceRefs) {
        result.push({ sourceRef, targetRef, type: edgeType });
      }
    }
  }
  return result;
}

/**
 * Verifies referential integrity, unique refs, zero dangling edge/callsite/diagnostic/seed/file refs,
 * accurate retained counts, and exact serialized character accounting on a compact context envelope.
 */
export function validateCompactEnvelopeIntegrity(
  envelope: CompactTaskContextEnvelope,
): EnvelopeIntegrityResult {
  const errors: string[] = [];
  const refs = new Set<string>();
  const fileRefs = new Set<string>();
  let symbolCount = 0;

  for (const group of envelope.files) {
    if (fileRefs.has(group.f)) errors.push(`Duplicate file ref "${group.f}".`);
    fileRefs.add(group.f);
    for (const sym of group.syms) {
      symbolCount += 1;
      const ref = sym[0];
      if (refs.has(ref)) errors.push(`Duplicate ref "${ref}".`);
      refs.add(ref);
    }
  }
  for (const sym of envelope.unfiled ?? []) {
    symbolCount += 1;
    const ref = sym[0];
    if (refs.has(ref)) errors.push(`Duplicate ref "${ref}".`);
    refs.add(ref);
  }
  for (const op of envelope.operations) {
    if (refs.has(op.ref)) errors.push(`Duplicate ref "${op.ref}".`);
    refs.add(op.ref);
  }

  for (const seed of envelope.seeds.resolved) {
    if (!refs.has(seed.ref)) {
      errors.push(`Resolved seed "${seed.input}" references missing ref "${seed.ref}".`);
    }
  }
  for (const amb of envelope.seeds.ambiguous) {
    for (const match of amb.matches) {
      if (!refs.has(match.ref)) {
        errors.push(`Ambiguous match "${match.nodeId}" references missing ref "${match.ref}".`);
      }
    }
  }

  const expandedEdges = expandCompactEdges(envelope);
  for (const edge of expandedEdges) {
    if (!refs.has(edge.sourceRef)) {
      errors.push(`Edge [${edge.sourceRef}, ${edge.targetRef}, ${edge.type}] references missing sourceRef.`);
    }
    if (!refs.has(edge.targetRef)) {
      errors.push(`Edge [${edge.sourceRef}, ${edge.targetRef}, ${edge.type}] references missing targetRef.`);
    }
  }

  const checkFileRef = (fileField: string, contextLabel: string): void => {
    if (/^f[1-9]\d*$/.test(fileField) && !fileRefs.has(fileField)) {
      errors.push(`${contextLabel} references missing file ref "${fileField}".`);
    }
  };

  for (const op of envelope.operations) {
    const opLabel = `Operation "${reconstructCompactOperationNodeId(op)}"`;
    for (const [fileField, , callRef, viaRef] of op.callsites) {
      checkFileRef(fileField, `${opLabel} callsite`);
      if (callRef !== null && !refs.has(callRef)) {
        errors.push(`${opLabel} callsite references missing callRef "${callRef}".`);
      }
      if (viaRef !== null && !refs.has(viaRef)) {
        errors.push(`${opLabel} callsite references missing viaRef "${viaRef}".`);
      }
    }
  }

  let diagnosticOccurrenceCount = 0;
  for (const diag of envelope.diagnostics) {
    const [fileField, , , , sites] = diag;
    checkFileRef(fileField, `Diagnostic in "${fileField}"`);
    for (const site of sites) {
      diagnosticOccurrenceCount += 1;
      const atIdx = site.indexOf('@');
      if (atIdx !== -1) {
        const ownerRef = site.slice(atIdx + 1);
        if (!refs.has(ownerRef)) {
          errors.push(`Diagnostic site "${site}" in "${fileField}" references missing ownerRef "${ownerRef}".`);
        }
      }
    }
  }

  for (const omission of envelope.analysisOmissions ?? []) {
    checkFileRef(omission.file, `Analysis omission at ${omission.file}:${omission.line}`);
  }

  if (envelope.snippets !== undefined) {
    const intervalsByFile = new Map<string, [number, number][]>();
    let redactedCount = 0;
    for (const snip of envelope.snippets) {
      checkFileRef(snip.f, `Snippet at ${snip.f}:${snip.lines[0]}-${snip.lines[1]}`);
      if (snip.sym !== null && !refs.has(snip.sym)) {
        errors.push(`Snippet at ${snip.f}:${snip.lines[0]} references missing sym "${snip.sym}".`);
      }
      const [startLine, endLine] = snip.lines;
      if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < 1 || endLine < startLine) {
        errors.push(`Snippet at ${snip.f} has invalid line range [${startLine}, ${endLine}].`);
      } else {
        const expectedLineCount = endLine - startLine + 1;
        const actualLineCount = snip.code.split('\n').length;
        if (actualLineCount !== expectedLineCount) {
          errors.push(
            `Snippet at ${snip.f}:${startLine}-${endLine} has ${actualLineCount} lines in code, expected ${expectedLineCount}.`,
          );
        }
        const existing = intervalsByFile.get(snip.f) ?? [];
        if (existing.some(([s, e]) => startLine <= e && endLine >= s)) {
          errors.push(`Snippet at ${snip.f}:${startLine}-${endLine} overlaps another snippet in the same file.`);
        }
        existing.push([startLine, endLine]);
        intervalsByFile.set(snip.f, existing);
      }
      if (snip.redacted === true) redactedCount += 1;
    }

    if (envelope.retrieval.retained.snippets !== envelope.snippets.length) {
      errors.push(
        `retained.snippets (${envelope.retrieval.retained.snippets}) does not match actual count (${envelope.snippets.length}).`,
      );
    }
    if (envelope.snippetSummary) {
      if (envelope.snippetSummary.retained !== envelope.snippets.length) {
        errors.push(
          `snippetSummary.retained (${envelope.snippetSummary.retained}) does not match actual count (${envelope.snippets.length}).`,
        );
      }
      if (envelope.snippetSummary.redacted !== redactedCount) {
        errors.push(
          `snippetSummary.redacted (${envelope.snippetSummary.redacted}) does not match actual count (${redactedCount}).`,
        );
      }
      for (const issue of envelope.snippetSummary.issues ?? []) {
        if (issue.file !== '*') {
          checkFileRef(issue.file, `Snippet issue for "${issue.file}"`);
        }
      }
    }
  }

  const totalRetainedNodes = symbolCount + envelope.operations.length;
  if (envelope.retrieval.retained.nodes !== totalRetainedNodes) {
    errors.push(
      `retained.nodes (${envelope.retrieval.retained.nodes}) does not match actual count (${totalRetainedNodes}).`,
    );
  }
  if (envelope.retrieval.retained.operations !== envelope.operations.length) {
    errors.push(
      `retained.operations (${envelope.retrieval.retained.operations}) does not match actual count (${envelope.operations.length}).`,
    );
  }
  if (envelope.retrieval.retained.edges !== expandedEdges.length) {
    errors.push(
      `retained.edges (${envelope.retrieval.retained.edges}) does not match actual count (${expandedEdges.length}).`,
    );
  }
  if (envelope.retrieval.retained.diagnostics !== diagnosticOccurrenceCount) {
    errors.push(
      `retained.diagnostics (${envelope.retrieval.retained.diagnostics}) does not match actual count (${diagnosticOccurrenceCount}).`,
    );
  }

  const serialized = JSON.stringify(envelope);
  if (envelope.retrieval.serializedCharacters !== serialized.length) {
    errors.push(
      `serializedCharacters (${envelope.retrieval.serializedCharacters}) does not match actual JSON length (${serialized.length}).`,
    );
  }
  if (serialized.length > envelope.retrieval.characterBudget) {
    errors.push(
      `Serialized length (${serialized.length}) exceeds characterBudget (${envelope.retrieval.characterBudget}).`,
    );
  }

  return { valid: errors.length === 0, errors };
}
