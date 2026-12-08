import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { SourceFileReadResult, SourceSnippetProvider } from '@fssync/core';
import {
  COMPLETE_FILE_CONTEXT_VERSION,
  coalesceFragmentsToCompleteFiles,
  type FragmentSpanInput,
} from './complete-file-context.js';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeMockProvider(
  files: Record<string, SourceFileReadResult>,
): SourceSnippetProvider {
  return {
    readFile(relPath: string): SourceFileReadResult {
      return files[relPath] ?? { status: 'missing', reason: 'not found' };
    },
  };
}

describe('F6.6f.4 experimental complete-file context coalescing', () => {
  it('coalesces small fresh files and multi-fragment high-coverage files with verified SHA-256 and eliminates duplicate fragments', () => {
    const smallFileLines = [
      'import { create } from "zustand";',
      'export const useThemeStore = create(() => ({',
      '  theme: "light",',
      '  toggle: () => {},',
      '}));',
    ];
    const smallText = smallFileLines.join('\n');
    const smallHash = sha256(smallText);

    // 160-line file (>140 default small-file cap) with 75% fragment coverage -> qualifies by coverage-ratio
    const mediumLines = Array.from(
      { length: 160 },
      (_, i) => `export const line_${i + 1} = ${i + 1};`,
    );
    const mediumText = mediumLines.join('\n');
    const mediumHash = sha256(mediumText);

    // Large 400-line file with only 5% coverage -> MUST remain as fragment
    const largeLines = Array.from(
      { length: 400 },
      (_, i) => `export const big_${i + 1} = "item_${i + 1}";`,
    );
    const largeText = largeLines.join('\n');
    const largeHash = sha256(largeText);

    const provider = makeMockProvider({
      'src/stores/themeStore.ts': { status: 'ok', lines: smallFileLines },
      'src/api/categories.ts': { status: 'ok', lines: mediumLines },
      'src/pages/StudioPage.tsx': { status: 'ok', lines: largeLines },
    });

    const fragments: FragmentSpanInput[] = [
      {
        id: 'f1',
        file: 'src/stores/themeStore.ts',
        startLine: 2,
        endLine: 4,
        text: smallFileLines.slice(1, 4).join('\n'),
        rank: 1,
      },
      {
        id: 'f2a',
        file: 'src/api/categories.ts',
        startLine: 1,
        endLine: 60,
        text: mediumLines.slice(0, 60).join('\n'),
        rank: 2,
      },
      {
        id: 'f2b',
        file: 'src/api/categories.ts',
        startLine: 61,
        endLine: 120,
        text: mediumLines.slice(60, 120).join('\n'),
        rank: 3,
      },
      {
        id: 'f3',
        file: 'src/pages/StudioPage.tsx',
        startLine: 10,
        endLine: 25,
        text: largeLines.slice(9, 25).join('\n'),
        rank: 4,
      },
    ];

    const res = coalesceFragmentsToCompleteFiles({
      fragments,
      sourceProvider: provider,
      snapshotFileHashes: {
        'src/stores/themeStore.ts': smallHash,
        'src/api/categories.ts': mediumHash,
        'src/pages/StudioPage.tsx': largeHash,
      },
    });

    expect(res.version).toBe(COMPLETE_FILE_CONTEXT_VERSION);
    expect(res.untrustedData).toBe(true);
    expect(res.metrics.filesCoalescedComplete).toBe(2);
    expect(res.metrics.filesKeptAsFragments).toBe(1);
    expect(res.metrics.fragmentsEliminated).toBe(1);
    expect(res.metrics.spillSafeCompliant).toBe(true);
    expect(res.metrics.freshnessFailures).toBe(0);

    const themeBlock = res.blocks.find((b) => b.file === 'src/stores/themeStore.ts')!;
    expect(themeBlock.representation).toBe('complete-file');
    expect(themeBlock.fileComplete).toBe(true);
    if (themeBlock.representation === 'complete-file') {
      expect(themeBlock.qualifiedBy).toBe('small-file');
      expect(themeBlock.sourceSha256).toBe(smallHash);
      expect(themeBlock.lineCount).toBe(5);
      expect(themeBlock.span).toEqual([1, 5]);
    }

    const catBlock = res.blocks.find((b) => b.file === 'src/api/categories.ts')!;
    expect(catBlock.representation).toBe('complete-file');
    expect(catBlock.fileComplete).toBe(true);
    if (catBlock.representation === 'complete-file') {
      expect(catBlock.qualifiedBy).toBe('coverage-ratio');
      expect(catBlock.coalescedFromCount).toBe(2);
      expect(catBlock.fragmentCoverageRatio).toBe(0.75);
    }

    const studioBlock = res.blocks.find((b) => b.file === 'src/pages/StudioPage.tsx')!;
    expect(studioBlock.representation).toBe('fragment');
    expect(studioBlock.fileComplete).toBe(false);
    if (studioBlock.representation === 'fragment') {
      expect(studioBlock.fallbackReason).toBe('exceeds-byte-cap');
    }
  });

  it('fails closed (never sets fileComplete: true) on stale, missing-hash, or rejected-sensitive files', () => {
    const provider = makeMockProvider({
      'src/stale.ts': { status: 'stale', reason: 'SHA-256 mismatch on disk' },
      'src/secret.env': { status: 'rejected-sensitive', reason: 'sensitive file blocked' },
      'src/unhashed.ts': { status: 'ok', lines: ['export const x = 1;'] },
    });

    const fragments: FragmentSpanInput[] = [
      { id: 's1', file: 'src/stale.ts', startLine: 1, endLine: 2, text: 'export const a = 1;', rank: 1 },
      { id: 's2', file: 'src/secret.env', startLine: 1, endLine: 1, text: 'API_KEY=secret', rank: 2 },
      { id: 's3', file: 'src/unhashed.ts', startLine: 1, endLine: 1, text: 'export const x = 1;', rank: 3 },
    ];

    const res = coalesceFragmentsToCompleteFiles({
      fragments,
      sourceProvider: provider,
      snapshotFileHashes: {
        'src/stale.ts': 'a'.repeat(64),
        'src/secret.env': 'b'.repeat(64),
        // src/unhashed.ts intentionally omitted
      },
    });

    expect(res.metrics.filesCoalescedComplete).toBe(0);
    expect(res.metrics.freshnessFailures).toBe(2); // stale + missing-snapshot-hash
    expect(res.metrics.providerRejections).toBe(1); // rejected-sensitive
    for (const block of res.blocks) {
      expect(block.fileComplete).toBe(false);
      expect(block.representation).toBe('fragment');
    }
  });

  it('enforces spill-safe UTF-8 budget ceiling and redacts secret-like literals inside complete files', () => {
    const linesA = [
      'export const label = "Ћирилица и српски текст";',
      'const token = "fssync_syn_secret_ghpad1234567890abcdefghijklmnopqrstuvwxyzABCD";',
      'export const ok = true;',
    ];
    const hashA = sha256(linesA.join('\n'));

    const linesB = Array.from({ length: 80 }, (_, i) => `export const pad_${i} = "${'x'.repeat(40)}";`);
    const hashB = sha256(linesB.join('\n'));

    const provider = makeMockProvider({
      'src/a.ts': { status: 'ok', lines: linesA },
      'src/b.ts': { status: 'ok', lines: linesB },
    });

    const res = coalesceFragmentsToCompleteFiles({
      fragments: [
        { id: 'a1', file: 'src/a.ts', startLine: 1, endLine: 1, text: linesA[0]!, rank: 1 },
        { id: 'b1', file: 'src/b.ts', startLine: 1, endLine: 2, text: linesB.slice(0, 2).join('\n'), rank: 2 },
      ],
      sourceProvider: provider,
      snapshotFileHashes: {
        'src/a.ts': hashA,
        'src/b.ts': hashB,
      },
      options: {
        maxTotalUtf8Bytes: 1_200, // Tight ceiling: allows src/a.ts complete, forces src/b.ts to fall back to fragment
      },
    });

    expect(res.metrics.spillSafeCompliant).toBe(true);
    expect(res.metrics.totalAccountedUtf8Bytes).toBeLessThanOrEqual(1_200);
    expect(res.metrics.filesCoalescedComplete).toBe(1);
    expect(res.metrics.budgetFallbacks).toBe(1);

    const aBlock = res.blocks.find((b) => b.file === 'src/a.ts')!;
    expect(aBlock.fileComplete).toBe(true);
    expect(aBlock.redacted).toBe(true);
    expect(aBlock.text).not.toContain('fssync_syn_secret_ghpad1234567890abcdefghijklmnopqrstuvwxyzABCD');

    const bBlock = res.blocks.find((b) => b.file === 'src/b.ts')!;
    expect(bBlock.fileComplete).toBe(false);
    if (bBlock.representation === 'fragment') {
      expect(bBlock.fallbackReason).toBe('budget-exceeded');
    }
  });
});
