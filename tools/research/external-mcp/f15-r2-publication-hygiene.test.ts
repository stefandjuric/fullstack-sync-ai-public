import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const iterations = path.join(repoRoot, 'docs/iterations');

describe('F15-R2 publication hygiene', () => {
  it('publicly tracked f15-r2 evidence files omit private absolute home paths', () => {
    const files = fs
      .readdirSync(iterations)
      .filter((name) => name.startsWith('f15-r2-') && (name.endsWith('.json') || name.endsWith('.txt') || name.endsWith('.md')))
      .map((name) => path.join(iterations, name));

    expect(files.length).toBeGreaterThan(5);

    const offenders: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      // Require a path-like continuation so prose mentioning the hygiene rule is not flagged.
      if (
        /\/home\/[^/\s"]+\/|\/Users\/[^/\s"]+\/|C:\\\\Users\\[^\\\s"]+\\/i.test(text)
      ) {
        offenders.push(path.relative(repoRoot, file));
      }
    }

    expect(offenders).toEqual([]);
  });
});
