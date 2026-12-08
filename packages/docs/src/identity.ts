import { createHash } from 'node:crypto';

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function compact(hex: string, length = 16): string {
  return hex.slice(0, length);
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Logical identities are content-fingerprint based for observations, and
 * explicit for approved requirements. Line numbers are never the sole key.
 *
 * Guarantees:
 * - Same logical inputs → same id (deterministic).
 * - Span-only / whitespace description changes can keep the same rule id when
 *   category + feature + condition fingerprint + evidence content hashes match.
 *
 * Limitations:
 * - Semantic rewrites (different condition meaning) produce a new id.
 * - Renames without stable entry-point keys may fork feature ids.
 * - Ambiguous matches must not be silently merged (callers compare fingerprints).
 */
export function featureLogicalId(input: {
  readonly name: string;
  readonly domain?: string;
  readonly module?: string;
  readonly entryPoints?: readonly string[];
}): string {
  const key = [
    'feature',
    normalizeToken(input.name),
    normalizeToken(input.domain ?? ''),
    normalizeToken(input.module ?? ''),
    ...(input.entryPoints ?? []).map(normalizeToken).sort(),
  ].join('\0');
  return `feat:${compact(sha256Hex(key))}`;
}

export function businessRuleLogicalId(input: {
  readonly category: string;
  readonly featureIds: readonly string[];
  readonly conditionFingerprint: string;
  readonly evidenceContentHashes?: readonly string[];
}): string {
  const key = [
    'rule',
    normalizeToken(input.category),
    ...[...input.featureIds].sort(),
    normalizeToken(input.conditionFingerprint),
    ...(input.evidenceContentHashes ?? []).map(normalizeToken).sort(),
  ].join('\0');
  return `rule:${compact(sha256Hex(key))}`;
}

/**
 * Approved requirements must be assigned explicitly. Auto-deriving from
 * observations is forbidden.
 */
export function assertExplicitRequirementId(id: string): string {
  if (!id.startsWith('req:')) {
    throw new Error(`ApprovedRequirement id must start with "req:" (got ${JSON.stringify(id)}).`);
  }
  if (id.length < 8) {
    throw new Error('ApprovedRequirement id is too short.');
  }
  return id;
}

export function evidenceLogicalId(input: {
  readonly kind: string;
  readonly sourceSnapshotId: string;
  readonly file?: string;
  readonly symbolName?: string;
  readonly contentHash?: string;
  readonly graphNodeId?: string;
  readonly sourceChunkId?: string;
}): string {
  const key = [
    'evidence',
    input.kind,
    input.sourceSnapshotId,
    input.file ?? '',
    input.symbolName ?? '',
    input.contentHash ?? '',
    input.graphNodeId ?? '',
    input.sourceChunkId ?? '',
  ].join('\0');
  return `ev:${compact(sha256Hex(key))}`;
}

export function relationshipLogicalId(input: {
  readonly kind: string;
  readonly fromId: string;
  readonly toId: string;
}): string {
  const key = ['rel', input.kind, input.fromId, input.toId].join('\0');
  return `rel:${compact(sha256Hex(key))}`;
}

export function testLogicalId(input: {
  readonly framework: string;
  readonly file: string;
  readonly symbolName: string;
}): string {
  const key = ['test', input.framework, input.file, input.symbolName].join('\0');
  return `test:${compact(sha256Hex(key))}`;
}

export function conditionFingerprint(input: {
  readonly structured?: { readonly kind: string; readonly subject?: string; readonly value?: string; readonly raw?: string };
  readonly opaqueEvidenceIds?: readonly string[];
  readonly description?: string;
}): string {
  if (input.structured) {
    return [
      input.structured.kind,
      input.structured.subject ?? '',
      input.structured.value ?? '',
      input.structured.raw ?? '',
    ].join('|');
  }
  if (input.opaqueEvidenceIds && input.opaqueEvidenceIds.length > 0) {
    return `opaque:${[...input.opaqueEvidenceIds].sort().join(',')}`;
  }
  return `desc:${normalizeToken(input.description ?? '')}`;
}
