import type { ExternalDocChunk, ExternalEvidenceProjection } from './types.js';

/** Eliminate duplicate documentation chunks by source URL + excerpt fingerprint. */
export function dedupeDocChunks(chunks: readonly ExternalDocChunk[]): ExternalDocChunk[] {
  const seen = new Set<string>();
  const out: ExternalDocChunk[] = [];
  for (const chunk of chunks) {
    const key = `${chunk.sourceUrl ?? ''}\n${chunk.excerpt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(chunk);
  }
  return out;
}

export function dedupeProjections(
  projections: readonly ExternalEvidenceProjection[],
): ExternalEvidenceProjection[] {
  const seen = new Set<string>();
  const out: ExternalEvidenceProjection[] = [];
  for (const p of projections) {
    const key = p.artifactFingerprint;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}
