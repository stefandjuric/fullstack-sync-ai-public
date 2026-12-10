import { redactText } from '@fssync/core';
import type { ODataImportSnapshot, ODataProjection } from './types.js';

export function projectODataModel(snapshot: ODataImportSnapshot): ODataProjection {
  const entityTypeCount = snapshot.definitions.filter((d) => d.kind === 'entity-type').length;
  const entitySetCount = snapshot.definitions.filter((d) => d.kind === 'entity-set').length;
  const operationCount = snapshot.definitions.filter(
    (d) => d.kind === 'action' || d.kind === 'function',
  ).length;

  const notes: string[] = [
    'Imported OData metadata is imported-tool-claim only.',
    'Does not prove runtime OData availability, deployed endpoints, CAP execution, or authorization enforcement.',
    'Does not imply Fiori runtime behavior.',
  ];
  if (snapshot.completeness === 'failed') {
    notes.push('Import failed — do not treat empty definitions as a clean model.');
  } else if (snapshot.completeness === 'partial') {
    notes.push('Import partial — unsupported constructs and omissions apply.');
  }
  if (snapshot.freshness === 'stale') {
    notes.push('Freshness stale relative to inventory content hash.');
  }
  for (const d of snapshot.diagnostics) {
    if (d.severity === 'error' || d.severity === 'warning') {
      notes.push(redactText(`${d.code}: ${d.message}`));
    }
  }

  return {
    schemaVersion: snapshot.schemaVersion,
    providerId: snapshot.providerId,
    completeness: snapshot.completeness,
    freshness: snapshot.freshness,
    metadataVersion: snapshot.metadataVersion,
    definitionCount: snapshot.definitions.length,
    entityTypeCount,
    entitySetCount,
    operationCount,
    relationshipCount: snapshot.relationships.length,
    unsupportedCount: snapshot.unsupported.length,
    diagnosticCount: snapshot.diagnostics.length,
    runtimeProven: false,
    notes: [...new Set(notes)],
    untrustedSourceData: true,
  };
}

export function formatODataProjectionReport(projection: ODataProjection): string {
  const lines = [
    `OData projection (${projection.schemaVersion})`,
    `completeness=${projection.completeness} freshness=${projection.freshness} version=${projection.metadataVersion ?? 'n/a'}`,
    `definitions=${projection.definitionCount} entityTypes=${projection.entityTypeCount} entitySets=${projection.entitySetCount} operations=${projection.operationCount}`,
    `runtimeProven=${projection.runtimeProven}`,
    '',
    'Notes:',
    ...projection.notes.map((n) => `- ${n}`),
  ];
  return `${lines.join('\n')}\n`;
}
