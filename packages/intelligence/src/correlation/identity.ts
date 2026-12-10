import { createHash } from 'node:crypto';
import type { CorrelationMatchMechanism, CorrelationRelationshipType } from './types.js';
import type { CorrelationOutcome } from '../types.js';

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function correlationRecordId(input: {
  readonly projectId: string;
  readonly relationshipType: CorrelationRelationshipType;
  readonly sourceEvidenceId: string;
  readonly targetEvidenceId: string;
  readonly resolution: CorrelationOutcome;
  readonly matchMechanism: CorrelationMatchMechanism;
}): string {
  const key = [
    input.projectId,
    input.relationshipType,
    input.sourceEvidenceId,
    input.targetEvidenceId,
    input.resolution,
    input.matchMechanism,
  ].join('\0');
  return `corr:${sha256Hex(key).slice(0, 24)}`;
}

export function localName(qualified: string): string {
  const idx = qualified.lastIndexOf('.');
  return idx >= 0 ? qualified.slice(idx + 1) : qualified;
}

export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}

export function normalizeOperationPath(path: string): string {
  return path.replace(/\{[^}]+\}/g, '{}').replace(/\/+$/, '').toLowerCase();
}

export function spansOverlap(
  a: { startLine: number; endLine: number },
  b: { startLine: number; endLine: number },
): boolean {
  return a.startLine <= b.endLine && a.endLine >= b.startLine;
}
