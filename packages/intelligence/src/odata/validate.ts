import {
  ANALYSIS_COMPLETENESS,
  FRESHNESS_STATES,
} from '../types.js';
import {
  ODATA_DEFINITION_KINDS,
  ODATA_PROVIDER_ID,
  ODATA_PROVIDER_VERSION,
  ODATA_RELATIONSHIP_TYPES,
  ODATA_SCHEMA_VERSION,
  type ODataImportSnapshot,
} from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isODataImportSnapshot(value: unknown): value is ODataImportSnapshot {
  if (!isRecord(value)) return false;
  if (value.schemaVersion !== ODATA_SCHEMA_VERSION) return false;
  if (value.providerId !== ODATA_PROVIDER_ID) return false;
  if (value.providerVersion !== ODATA_PROVIDER_VERSION) return false;
  if (typeof value.projectId !== 'string') return false;
  if (typeof value.sourceSnapshotId !== 'string') return false;
  if (typeof value.cacheKey !== 'string') return false;
  if (value.claimClass !== 'imported-tool-claim') return false;
  if (value.runtimeProven !== false) return false;
  if (!ANALYSIS_COMPLETENESS.includes(value.completeness as never)) return false;
  if (!FRESHNESS_STATES.includes(value.freshness as never)) return false;
  if (!Array.isArray(value.definitions)) return false;
  if (!Array.isArray(value.relationships)) return false;
  if (!Array.isArray(value.diagnostics)) return false;
  if (!Array.isArray(value.artifactHashes)) return false;
  if (!Array.isArray(value.evidence)) return false;
  for (const def of value.definitions) {
    if (!isRecord(def)) return false;
    if (!ODATA_DEFINITION_KINDS.includes(def.kind as never)) return false;
    if (typeof def.qualifiedName !== 'string') return false;
  }
  for (const rel of value.relationships) {
    if (!isRecord(rel)) return false;
    if (!ODATA_RELATIONSHIP_TYPES.includes(rel.type as never)) return false;
  }
  return true;
}

export function validateODataImportSnapshot(value: unknown): ODataImportSnapshot {
  if (!isODataImportSnapshot(value)) {
    throw new Error('Invalid ODataImportSnapshot');
  }
  return value;
}
