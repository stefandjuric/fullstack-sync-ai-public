import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assessIncrementalCapabilities,
  executeIncrementalRefreshExperiment,
  planIncrementalRefresh,
} from './incremental-analysis.js';
import { refreshLifecycleArtifacts } from './refresh.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');
const validFixture = path.join(repoRoot, 'fixtures/valid-project');
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) fs.rmSync(d, { recursive: true, force: true });
  }
});

function copyFixture(source: string): string {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-r7-plan-'));
  tempDirs.push(base);
  const root = path.join(base, 'fixture');
  fs.cpSync(source, root, { recursive: true });
  return root;
}

describe('F14-R7 incremental invalidation planner', () => {
  it('reports analyzer scope limitations explicitly', () => {
    const audit = assessIncrementalCapabilities();
    expect(audit.supportsTrueAnalyzerIncrementalExecution).toBe(false);
    expect(
      audit.analyzers.some(
        (a) => a.analyzer === 'react-analyzer' && a.authoritativeScope === 'project',
      ),
    ).toBe(true);
  });

  it('plans NO_CHANGE when inventory hash and artifacts match', () => {
    const root = copyFixture(validFixture);
    const first = refreshLifecycleArtifacts({ projectRoot: root });
    expect(first.ok).toBe(true);

    const plan = planIncrementalRefresh({ projectRoot: root });
    expect(plan.scope).toBe('NO_CHANGE');
    expect(plan.fallbackApplied).toBe(false);
  });

  it('plans project-level analyzer refresh for source changes', () => {
    const root = copyFixture(validFixture);
    const first = refreshLifecycleArtifacts({ projectRoot: root });
    expect(first.ok).toBe(true);

    fs.appendFileSync(path.join(root, 'apps/web/src/api.ts'), '\nexport const r7Mutation = 7;\n');
    const plan = planIncrementalRefresh({ projectRoot: root });
    expect(plan.scope).toBe('PROJECT_ANALYZER_REFRESH');
    expect(plan.fallbackApplied).toBe(true);
    expect(plan.reasons.includes('analyzer-scope-project-level')).toBe(true);
  });

  it('executes conservatively and detects concurrent source mutation after refresh', () => {
    const root = copyFixture(validFixture);
    const first = refreshLifecycleArtifacts({ projectRoot: root });
    expect(first.ok).toBe(true);

    const exec1 = executeIncrementalRefreshExperiment({ projectRoot: root });
    expect(exec1.plan.scope).toBe('NO_CHANGE');
    expect(exec1.refresh.ok).toBe(true);

    fs.appendFileSync(path.join(root, 'apps/web/src/components/View.tsx'), '\n// r7\n');
    const exec2 = executeIncrementalRefreshExperiment({ projectRoot: root });
    expect(exec2.plan.scope).toBe('PROJECT_ANALYZER_REFRESH');
    expect(exec2.refresh.ok).toBe(true);
  });
});
