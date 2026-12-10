import type { ProviderDiagnostic } from '../types.js';
import type {
  CsnDefinitionProjection,
  CsnImportSnapshot,
  CsnProjection,
  CsnRelationshipProjection,
} from './types.js';
import { CSN_PROVIDER_ID, CSN_SCHEMA_VERSION } from './types.js';

/**
 * Redacted projection: useful semantic evidence without raw artifact dumps or sensitive values.
 */
export function projectCsnModel(snapshot: CsnImportSnapshot): CsnProjection {
  const definitions: CsnDefinitionProjection[] = snapshot.definitions.map((d) => ({
    id: d.id,
    qualifiedName: d.qualifiedName,
    kind: d.kind,
    elementCount: d.elements.length,
    operationCount: d.operations.length,
    annotationKeys: d.annotations.map((a) => a.key),
    locationResolution: d.location?.resolution,
  }));

  const relationships: CsnRelationshipProjection[] = snapshot.relationships.map((r) => ({
    id: r.id,
    type: r.type,
    from: r.from,
    to: r.to,
    targetResolved: r.targetResolved,
  }));

  const notes: string[] = [
    'Projection is imported-tool-claim only; not runtime-verified CAP behavior.',
    'Associations/compositions are semantic model relationships, not dependency-graph edges.',
  ];
  if (snapshot.annotationOmissionCount > 0) {
    notes.push(`Omitted ${snapshot.annotationOmissionCount} non-allowlisted annotation application(s).`);
  }
  if (snapshot.unsupported.length > 0) {
    notes.push(`Unsupported definitions: ${snapshot.unsupported.length}`);
  }

  const diagnostics: ProviderDiagnostic[] = snapshot.diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    message: d.message,
    stage: d.stage,
    detail: d.detail,
  }));

  return {
    schemaVersion: CSN_SCHEMA_VERSION,
    providerId: CSN_PROVIDER_ID,
    completeness: snapshot.completeness,
    freshness: snapshot.freshness,
    definitionCount: definitions.length,
    relationshipCount: relationships.length,
    unsupportedCount: snapshot.unsupported.length,
    annotationOmissionCount: snapshot.annotationOmissionCount,
    namespaces: snapshot.modelIdentity.namespaces,
    definitions,
    relationships,
    diagnostics,
    notes,
    untrustedSourceData: true,
  };
}

export function formatCsnProjectionReport(projection: CsnProjection): string {
  const lines = [
    `# SAP CSN projection (${projection.providerId})`,
    `- completeness: ${projection.completeness}`,
    `- freshness: ${projection.freshness}`,
    `- definitions: ${projection.definitionCount}`,
    `- relationships: ${projection.relationshipCount}`,
    `- unsupported: ${projection.unsupportedCount}`,
    `- annotation omissions: ${projection.annotationOmissionCount}`,
    `- namespaces: ${projection.namespaces.join(', ') || '(none)'}`,
    '',
    '## Notes',
    ...projection.notes.map((n) => `- ${n}`),
  ];
  return `${lines.join('\n')}\n`;
}
