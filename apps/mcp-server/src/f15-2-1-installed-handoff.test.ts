import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const harness = path.join(
  repoRoot,
  'packages/eval/scripts/f15-2-1-installed-verification.mjs',
);
const resultsPath = path.join(repoRoot, 'docs/iterations/f15-2-1-mcp-workflow-results.json');

describe('F15.2.1 installed MCP handoff evidence', () => {
  it('ships the isolated preview-package verification harness', () => {
    expect(fs.existsSync(harness)).toBe(true);
    const text = fs.readFileSync(harness, 'utf8');
    expect(text).toContain('fssync-mcp');
    expect(text).toContain('includeIntelligence');
    expect(text).toContain('characterBudget');
    expect(text).toContain('inventoryUnchangedByMcp');
  });

  it('records installed MCP stdio results when previously measured', () => {
    if (!fs.existsSync(resultsPath)) {
      expect(fs.existsSync(harness)).toBe(true);
      return;
    }
    const results = JSON.parse(fs.readFileSync(resultsPath, 'utf8')) as {
      toolCount: number;
      includeIntelligenceDefaultOff: boolean;
      inventoryUnchangedByMcp: boolean;
      budgets: Record<string, { withinBudget: boolean; hasCsn?: boolean; hasOdata?: boolean }>;
      ok: boolean;
    };
    expect(results.toolCount).toBe(19);
    expect(results.includeIntelligenceDefaultOff).toBe(true);
    expect(results.inventoryUnchangedByMcp).toBe(true);
    expect(results.budgets['80000']?.withinBudget).toBe(true);
    expect(results.budgets['80000']?.hasCsn).toBe(true);
    expect(results.budgets['80000']?.hasOdata).toBe(true);
    expect(results.ok).toBe(true);
  });
});
