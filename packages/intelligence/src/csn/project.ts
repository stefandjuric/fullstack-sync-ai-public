import type { ProviderDiagnostic, ResolvedSourceLocation } from '../types.js';
import type {
  CsnDefinitionProjection,
  CsnImportSnapshot,
  CsnProjection,
  CsnRelationshipProjection,
} from './types.js';
import { CSN_PROVIDER_ID, CSN_SCHEMA_VERSION } from './types.js';

function locationFields(
  location: ResolvedSourceLocation | undefined,
): Pick<
  CsnDefinitionProjection,
  | 'file'
  | 'startLine'
  | 'startColumn'
  | 'endLine'
  | 'endColumn'
  | 'spanCompleteness'
  | 'origin'
  | 'freshness'
  | 'confidence'
  | 'nameTokenEndLine'
  | 'nameTokenEndColumn'
  | 'candidates'
> {
  if (!location) return {};
  const startLine = location.startLine ?? location.span?.startLine;
  const startColumn = location.startColumn ?? location.span?.startColumn;
  return {
    ...(location.resolvedPath ? { file: location.resolvedPath } : {}),
    ...(startLine !== undefined ? { startLine } : {}),
    ...(startColumn !== undefined ? { startColumn } : {}),
    ...(location.span
      ? { endLine: location.span.endLine, endColumn: location.span.endColumn }
      : {}),
    ...(location.spanCompleteness ? { spanCompleteness: location.spanCompleteness } : {}),
    ...(location.locationOrigin ? { origin: location.locationOrigin } : {}),
    ...(location.locationFreshness ? { freshness: location.locationFreshness } : {}),
    ...(location.confidence ? { confidence: location.confidence } : {}),
    ...(location.nameTokenSpan
      ? {
          nameTokenEndLine: location.nameTokenSpan.endLine,
          nameTokenEndColumn: location.nameTokenSpan.endColumn,
        }
      : {}),
    ...(location.candidates && location.candidates.length > 0
      ? {
          candidates: location.candidates.map((c) => ({
            file: c.file,
            startLine: c.startLine,
            startColumn: c.startColumn,
            ...(c.endLine !== undefined ? { endLine: c.endLine } : {}),
            ...(c.endColumn !== undefined ? { endColumn: c.endColumn } : {}),
            ...(c.spanCompleteness ? { spanCompleteness: c.spanCompleteness } : {}),
            ...(c.kind ? { kind: c.kind } : {}),
            ...(c.qualifiedName ? { qualifiedName: c.qualifiedName } : {}),
            reason: c.reason,
          })),
        }
      : {}),
  };
}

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
    ...locationFields(d.location),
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
  notes.push(
    'Definition locations may be compiler-declared, source-verified, declaration-verified, inferred, ambiguous, or unresolved.',
  );
  notes.push(
    'name-token covers the declaration name; declaration-verified covers an independently checked declaration body.',
  );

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
