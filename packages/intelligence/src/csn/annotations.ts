import type { CsnAnnotationValue, CsnImportLimits } from './types.js';
import { DEFAULT_CSN_ANNOTATION_ALLOWLIST } from './types.js';

function escapeRegex(pattern: string): string {
  return pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Allowlist entry may be exact (`@title`) or prefix wildcard (`@UI.*`, `@Common.*`). */
export function annotationAllowed(key: string, allowlist: readonly string[]): boolean {
  for (const entry of allowlist) {
    if (entry.endsWith('.*')) {
      const prefix = entry.slice(0, -1); // keep trailing '.'
      if (key === entry.slice(0, -2) || key.startsWith(prefix)) return true;
      continue;
    }
    if (key === entry) return true;
    // Also allow dotted variants matching prefix patterns written without .*
    if (entry.includes('*')) {
      const re = new RegExp(`^${escapeRegex(entry).replace(/\\\*/g, '.*')}$`);
      if (re.test(key)) return true;
    }
  }
  return false;
}

export function defaultAnnotationAllowlist(): readonly string[] {
  return [...DEFAULT_CSN_ANNOTATION_ALLOWLIST];
}

function jsonByteLength(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function jsonDepth(value: unknown, depth = 0, max = 64): number {
  if (depth > max) return depth;
  if (!value || typeof value !== 'object') return depth;
  let deepest = depth;
  const entries = Array.isArray(value) ? value : Object.values(value as object);
  for (const child of entries) {
    deepest = Math.max(deepest, jsonDepth(child, depth + 1, max));
    if (deepest > max) return deepest;
  }
  return deepest;
}

function looksSensitiveKey(key: string): boolean {
  return /(password|secret|token|credential|api[_-]?key|authorization)/i.test(key);
}

function redactValue(value: unknown, limits: CsnImportLimits): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') {
    if (value.length > limits.maxStringLength) {
      return `${value.slice(0, limits.maxStringLength)}…`;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 32).map((v) => redactValue(v, limits));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 64)) {
      if (looksSensitiveKey(k)) {
        out[k] = '[redacted]';
      } else {
        out[k] = redactValue(v, limits);
      }
    }
    return out;
  }
  return '[unsupported-value]';
}

export interface AnnotationExtraction {
  readonly retained: CsnAnnotationValue[];
  readonly omittedCount: number;
}

/**
 * Extract allowlisted annotations from a CSN definition/element record.
 * Keys may appear as top-level `@foo` fields or under an `annotations` map.
 */
export function extractAnnotations(
  record: Record<string, unknown>,
  allowlist: readonly string[],
  limits: CsnImportLimits,
): AnnotationExtraction {
  const retained: CsnAnnotationValue[] = [];
  let omittedCount = 0;

  const candidates: Array<{ key: string; value: unknown }> = [];
  for (const [key, value] of Object.entries(record)) {
    if (key.startsWith('@')) {
      candidates.push({ key, value });
    }
  }
  const nested = record.annotations;
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    for (const [key, value] of Object.entries(nested as Record<string, unknown>)) {
      const normalized = key.startsWith('@') ? key : `@${key}`;
      candidates.push({ key: normalized, value });
    }
  }

  for (const { key, value } of candidates) {
    if (!annotationAllowed(key, allowlist)) {
      omittedCount += 1;
      continue;
    }
    if (looksSensitiveKey(key)) {
      retained.push({ key, valueKind: 'redacted', value: '[redacted]' });
      continue;
    }
    const depth = jsonDepth(value);
    if (depth > limits.maxAnnotationDepth) {
      retained.push({ key, valueKind: 'omitted-oversized', value: null });
      omittedCount += 1;
      continue;
    }
    const bytes = jsonByteLength(value);
    if (bytes > limits.maxAnnotationValueBytes) {
      retained.push({ key, valueKind: 'omitted-oversized', value: null });
      omittedCount += 1;
      continue;
    }
    let valueKind: CsnAnnotationValue['valueKind'] = 'scalar';
    if (Array.isArray(value)) valueKind = 'array';
    else if (value && typeof value === 'object') valueKind = 'object';
    retained.push({
      key,
      valueKind,
      value: redactValue(value, limits),
    });
  }

  retained.sort((a, b) => a.key.localeCompare(b.key));
  return { retained, omittedCount };
}
