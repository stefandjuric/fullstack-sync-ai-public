import { describe, expect, it } from 'vitest';
import type { ScanReport } from '@fssync/core';
import { renderConsole, renderJson, renderMarkdown } from './render.js';

const report: ScanReport = {
  schemaVersion: '1.1.0',
  tool: 'fullstack-sync-ai',
  summary: {
    totalCalls: 1,
    matchedCalls: 0,
    unresolvedCalls: 0,
    errors: 1,
    warnings: 0,
    infos: 1,
    filesScanned: 1,
    fullyResolvedCalls: 1,
    partiallyResolvedCalls: 0,
    operationsMatched: 0,
    requestBodiesChecked: 0,
    requestBodiesPartial: 0,
    responseSchemasChecked: 0,
    responseSchemasPartial: 0,
    unsupportedPatterns: 0,
  },
  filesScanned: ['apps/web/src/api.ts'],
  calls: [],
  findings: [
    {
      ruleId: 'ENDPOINT_NOT_FOUND',
      severity: 'error',
      description: 'No OpenAPI path matches GET /api/reports.',
      file: 'apps/web/src/api.ts',
      line: 4,
      column: 9,
      expected: 'A documented path',
      observed: 'GET /api/reports',
      confidence: 'high',
      evidence: ['URL pattern /api/reports'],
      suggestion: 'Add the path to the contract.',
    },
    {
      ruleId: 'UNRESOLVED_CALL',
      severity: 'info',
      description: 'Noted for the info counter.',
      file: 'apps/web/src/api.ts',
      line: 8,
      column: 3,
      expected: null,
      observed: null,
      confidence: 'low',
      evidence: [],
      suggestion: 'Inspect the call.',
    },
  ],
};

describe('reporters', () => {
  it('renders console, markdown, and stable JSON', () => {
    const json = JSON.parse(renderJson(report)) as ScanReport;
    expect(json.schemaVersion).toBe('1.1.0');
    expect(json.summary.infos).toBe(1);
    expect(Object.keys(json)).toEqual([
      'schemaVersion',
      'tool',
      'summary',
      'filesScanned',
      'calls',
      'findings',
    ]);
    expect(renderConsole(report)).toContain('ERROR ENDPOINT_NOT_FOUND');
    expect(renderConsole(report)).toContain('apps/web/src/api.ts:4:9');
    expect(renderConsole(report)).toContain('Info: 1');
    expect(renderMarkdown(report)).toContain('### ENDPOINT_NOT_FOUND (error)');
    expect(renderMarkdown(report)).toContain('Next step: Add the path to the contract.');
  });
});
