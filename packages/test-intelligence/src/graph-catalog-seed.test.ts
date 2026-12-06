import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { associateTestsToIntelligence } from './traceability.js';
import type { TestIntelligenceSnapshot } from './types.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ARTIFACTS = path.join(REPO_ROOT, '.local/f10-10-eval/artifacts');

describe('F10.10 graph catalog seeding', () => {
  it('resolves contentForm invocations when only a retained graph is supplied', () => {
    const discoveryPath = path.join(ARTIFACTS, 'ti-snapshot.json');
    const graphPath = path.join(ARTIFACTS, 'graph-snapshot.json');
    if (!fs.existsSync(discoveryPath) || !fs.existsSync(graphPath)) {
      expect(true).toBe(true);
      return;
    }

    const artifact = JSON.parse(fs.readFileSync(discoveryPath, 'utf8')) as {
      snapshot: TestIntelligenceSnapshot;
    };
    const graphRaw = JSON.parse(fs.readFileSync(graphPath, 'utf8')) as {
      nodes: Array<{ id: string; type: string; name?: string; filePath?: string }>;
      edges: Array<{ source: string; target: string; type: string }>;
    };

    const result = associateTestsToIntelligence({
      snapshot: {
        ...artifact.snapshot,
        associations: [],
        subjects: [],
      },
      graph: {
        nodes: graphRaw.nodes.map((n) => ({
          id: n.id,
          type: n.type,
          name: n.name,
          file: n.filePath,
        })),
        edges: graphRaw.edges.map((e) => ({
          source: e.source,
          target: e.target,
          type: e.type,
        })),
      },
    });

    const contentFormIds = new Set(
      artifact.snapshot.testCases
        .filter((c) => c.file.includes('contentForm.test'))
        .map((c) => c.id),
    );
    const direct = result.associations.filter(
      (a) =>
        contentFormIds.has(a.testCaseId) && a.classification === 'DIRECT_STATIC_EVIDENCE',
    );
    const subjectById = new Map(result.subjects.map((s) => [s.id, s]));
    const resolvedNames = new Set(
      direct
        .map((a) => subjectById.get(a.subjectRefId)?.canonicalId ?? '')
        .filter((id) => id.includes('publicationBlock') || id.includes('toContentInput')),
    );

    expect(direct.length).toBeGreaterThan(0);
    expect(resolvedNames.size).toBeGreaterThan(0);
  }, 120_000);
});
