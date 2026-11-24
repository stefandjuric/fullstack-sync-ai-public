import type {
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
