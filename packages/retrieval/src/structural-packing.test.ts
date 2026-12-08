import { createHash } from 'node:crypto';
import { SOURCE_CHUNK_SCHEMA_VERSION, type SourceChunk } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import type { FusedHybridCandidate } from './rrf.js';
import {
  consolidateStructuralCandidates,
  estimateDuplicateSourceChars,
  spanFullyContained,
  spansAdjacent,
  spansOverlap,
} from './structural-packing.js';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function cand(
  id: string,
  file: string,
  startLine: number,
  endLine: number,
  text: string,
  score: number,
): FusedHybridCandidate {
  const span = { startLine, startColumn: 1, endLine, endColumn: 10 };
  const chunk: SourceChunk = {
    schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
    id,
    file,
    kind: 'function',
    symbolName: id,
    enclosingSymbol: null,
    span,
    text,
    contentHash: sha256(text),
    sourceFileHash: 'f'.repeat(64),
    graphNodeIds: [],
    parentChunkId: null,
    childChunkIds: [],
    completeness: 'complete',
    oversized: false,
    redacted: true,
    untrustedSourceData: true,
  };
  return {
    rank: 1,
    chunkId: id,
    fusedScore: score,
    contributions: { graph: score / 2, bm25: score / 2, embedding: 0 },
    graphRank: 1,
    bm25Rank: 1,
    embeddingRank: null,
    bm25Score: score,
    embeddingScore: null,
    bm25MatchedTerms: [],
    sources: ['bm25'],
    graphAssociation: 'none',
    graphDistance: null,
    graphNodeIds: [],
    isOrphan: false,
    hasAmbiguousOwnership: false,
    file,
    kind: 'function',
    symbolName: id,
    enclosingSymbol: null,
    span,
    completeness: 'complete',
    redacted: true,
    contentHash: chunk.contentHash,
    sourceFileHash: chunk.sourceFileHash,
    untrustedSourceData: true,
    chunk,
  };
}

describe('F14-R5 structural packing helpers', () => {
  it('detects overlap, containment, and adjacency', () => {
    expect(
      spansOverlap(
        { startLine: 1, startColumn: 1, endLine: 10, endColumn: 1 },
        { startLine: 5, startColumn: 1, endLine: 15, endColumn: 1 },
      ),
    ).toBe(true);
    expect(
      spanFullyContained(
        { startLine: 5, startColumn: 1, endLine: 8, endColumn: 1 },
        { startLine: 1, startColumn: 1, endLine: 10, endColumn: 1 },
      ),
    ).toBe(true);
    expect(
      spansAdjacent(
        { startLine: 1, startColumn: 1, endLine: 4, endColumn: 10 },
        { startLine: 5, startColumn: 1, endLine: 8, endColumn: 1 },
      ),
    ).toBe(true);
  });

  it('overlap-dedup keeps container and avoids re-emitting contained text', () => {
    const outer = cand('outer', 'a.ts', 1, 20, 'OUTER'.repeat(40), 1.0);
    const inner = cand('inner', 'a.ts', 5, 10, 'INNER'.repeat(10), 0.5);
    const report = consolidateStructuralCandidates([inner, outer], 'overlap-dedup');
    expect(report.outputCount).toBe(1);
    expect(report.overlapsMerged).toBeGreaterThanOrEqual(1);
    expect(report.duplicateCharsAvoided).toBeGreaterThan(0);
    expect(report.candidates[0]!.text).toBe(outer.chunk.text);
    expect(report.candidates[0]!.provenance.some((p) => p.role === 'contained')).toBe(true);
  });

  it('adjacent-merge concatenates retrieved texts only and recomputes content hash', () => {
    const a = cand('a', 'a.ts', 1, 3, 'aaa', 0.9);
    const b = cand('b', 'a.ts', 4, 6, 'bbb', 0.8);
    const report = consolidateStructuralCandidates([a, b], 'adjacent-merge');
    expect(report.adjacentMerged).toBe(1);
    expect(report.outputCount).toBe(1);
    expect(report.candidates[0]!.text).toContain('aaa');
    expect(report.candidates[0]!.text).toContain('bbb');
    expect(report.candidates[0]!.mergedRange).toBe(true);
    expect(sha256(report.candidates[0]!.text)).toBe(report.candidates[0]!.contentHash);
  });

  it('estimates naive duplicate fraction when overlaps are not omitted', () => {
    const rows = [
      { file: 'a.ts', span: { startLine: 1, startColumn: 1, endLine: 10, endColumn: 1 }, text: 'x'.repeat(100) },
      { file: 'a.ts', span: { startLine: 5, startColumn: 1, endLine: 15, endColumn: 1 }, text: 'y'.repeat(100) },
    ];
    const est = estimateDuplicateSourceChars(rows);
    expect(est.duplicateFraction).toBeGreaterThan(0);
  });

  it('off mode is identity', () => {
    const a = cand('a', 'a.ts', 1, 2, 'a', 1);
    const b = cand('b', 'b.ts', 1, 2, 'b', 1);
    const report = consolidateStructuralCandidates([a, b], 'off');
    expect(report.outputCount).toBe(2);
    expect(report.overlapsMerged).toBe(0);
  });
});
