import { createHash } from 'node:crypto';

/** Content hash for authorization / integrity (sha256). Not a password hash. */
export function contentHash(content: string): string {
  return `sha256:${createHash('sha256').update(content, 'utf8').digest('hex')}`;
}

/** Non-cryptographic fingerprint compatible with generation path helpers when needed. */
export function fnv1aHash(content: string): string {
  let h = 2166136261;
  for (let i = 0; i < content.length; i += 1) {
    h ^= content.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv1a:${(h >>> 0).toString(16)}`;
}
