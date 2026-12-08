import { createHash } from 'node:crypto';
import fs from 'node:fs';

export function sha256Buffer(buf: Buffer | string): string {
  return createHash('sha256').update(buf).digest('hex');
}

export function sha256File(absolutePath: string): string {
  const data = fs.readFileSync(absolutePath);
  return sha256Buffer(data);
}

export function sha256JsonCanonical(value: unknown): string {
  return sha256Buffer(stableStringify(value));
}

/** Deterministic JSON stringify with sorted object keys. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      out[key] = sortValue(obj[key]);
    }
    return out;
  }
  return value;
}
