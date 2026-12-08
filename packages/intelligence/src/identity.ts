import { createHash } from 'node:crypto';

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function compact(hex: string, length = 16): string {
  return hex.slice(0, length);
}

export function sha256Buffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

export function sha256OfFileBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function toolKey(input: {
  readonly name: string;
  readonly version?: string;
  readonly organization?: string;
}): string {
  return ['tool', input.organization ?? '', input.name, input.version ?? '']
    .map((p) => p.trim().toLowerCase())
    .join('\0');
}

export function ruleKey(input: {
  readonly toolKey: string;
  readonly ruleId: string;
}): string {
  return `rule:${compact(sha256Hex(`${input.toolKey}\0${input.ruleId}`))}`;
}

export function runId(input: {
  readonly artifactSha256: string;
  readonly runIndex: number;
  readonly toolKey: string;
}): string {
  return `run:${compact(sha256Hex(`${input.artifactSha256}\0${input.runIndex}\0${input.toolKey}`))}`;
}

function sortedRecordKey(record: Readonly<Record<string, string>>): string {
  return Object.keys(record)
    .sort()
    .map((k) => `${k}=${record[k]}`)
    .join('&');
}

/**
 * Occurrence identity is unique per import occurrence before dedupe.
 * Logical identity prefers scoped fingerprints (toolKey + fingerprint map),
 * never message-alone and never global fingerprint-only merges across tools.
 */
export function findingLogicalId(input: {
  readonly toolKey: string;
  readonly ruleId: string;
  readonly fingerprints: Readonly<Record<string, string>>;
  readonly partialFingerprints: Readonly<Record<string, string>>;
  readonly primaryUri?: string;
  readonly regionKey?: string;
  readonly messageHash: string;
  readonly artifactSha256: string;
}): string {
  const fp = sortedRecordKey(input.fingerprints);
  const pfp = sortedRecordKey(input.partialFingerprints);
  if (fp.length > 0 || pfp.length > 0) {
    const key = ['logical', input.toolKey, input.ruleId, fp, pfp, input.artifactSha256].join('\0');
    return `find:${compact(sha256Hex(key))}`;
  }
  const key = [
    'logical',
    input.toolKey,
    input.ruleId,
    input.primaryUri ?? '',
    input.regionKey ?? '',
    input.messageHash,
    input.artifactSha256,
  ].join('\0');
  return `find:${compact(sha256Hex(key))}`;
}

export function findingOccurrenceId(input: {
  readonly logicalId: string;
  readonly runId: string;
  readonly resultIndex: number;
}): string {
  return `occ:${compact(sha256Hex(`${input.logicalId}\0${input.runId}\0${input.resultIndex}`))}`;
}

export function messageHash(message: string): string {
  return compact(sha256Hex(message), 12);
}

export function regionKey(span?: {
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}): string | undefined {
  if (!span) return undefined;
  return `${span.startLine}:${span.startColumn}-${span.endLine}:${span.endColumn}`;
}

export function cacheKey(parts: {
  readonly providerVersion: string;
  readonly schemaVersion: string;
  readonly configHash: string;
  readonly artifactHashes: readonly string[];
  readonly sourceSnapshotHash?: string;
}): string {
  const key = [
    parts.providerVersion,
    parts.schemaVersion,
    parts.configHash,
    ...[...parts.artifactHashes].sort(),
    parts.sourceSnapshotHash ?? '',
  ].join('\0');
  return compact(sha256Hex(key), 32);
}

export function configHash(input: unknown): string {
  return compact(sha256Hex(stableStringify(input)), 16);
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = sortValue(obj[key]);
    }
    return sorted;
  }
  return value;
}

export function evidenceId(input: {
  readonly kind: string;
  readonly sourceSnapshotId: string;
  readonly file?: string;
  readonly contentHash?: string;
  readonly findingLogicalId: string;
}): string {
  const key = [
    'evidence',
    input.kind,
    input.sourceSnapshotId,
    input.file ?? '',
    input.contentHash ?? '',
    input.findingLogicalId,
  ].join('\0');
  return `ev:${compact(sha256Hex(key))}`;
}
