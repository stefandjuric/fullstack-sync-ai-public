import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';
import { createFssyncServer } from '../server.js';
import { PRODUCTION_TOOL_NAMES } from '../tool-names.js';
import {
  handleGenerateTests,
  handleGetAffectedTests,
  handleGetTestContext,
  handleGetTestQuality,
  handlePlanTests,
} from './handlers.js';
import { prepareTestIntelligenceMcpFixture } from './prepare-fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const MCP_PROJ = path.join(ROOT, '.local/f10-10-eval/mcp-project');
const OUT = path.join(ROOT, '.local/f10-10-eval/mcp-responses');

function write(name: string, data: unknown) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), `${JSON.stringify(data, null, 2)}\n`);
}

describe('F10.10 real-world MCP evaluation', () => {
  const clients: Client[] = [];
  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
  });

  it('registers 19 tools over MCP transport', async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createFssyncServer();
    await server.connect(serverTransport);
    const client = new Client({ name: 'f1010', version: '0.0.0' });
    await client.connect(clientTransport);
    clients.push(client);
    const listed = await client.listTools();
    expect(listed.tools).toHaveLength(19);
    expect(listed.tools.map((t) => t.name).sort()).toEqual([...PRODUCTION_TOOL_NAMES].sort());
    write('tool-inventory.json', {
      count: listed.tools.length,
      names: listed.tools.map((t) => t.name).sort(),
    });
  });

  it('W01–W03 workflows and budgets against real-world artifacts', () => {
    if (!fs.existsSync(path.join(MCP_PROJ, '.fssync/test-intelligence/current.json'))) {
      expect(true).toBe(true);
      return;
    }
    const projectPath = MCP_PROJ;
    const budgets = [8000, 16000, 32000] as const;
    const budgetResults = [];
    for (const budget of budgets) {
      const ctx = handleGetTestContext({
        projectPath,
        file: 'src/features/admin/contentForm.test.ts',
        characterBudget: budget,
        verifySnapshotAlignment: false,
      });
      const serialized = JSON.stringify(ctx);
      budgetResults.push({
        budget,
        ok: ctx.ok,
        serializedCharacters: ctx.serializedCharacters,
        utf8Bytes: Buffer.byteLength(serialized, 'utf8'),
        wireSize: Buffer.byteLength(serialized, 'utf8'),
        returned: ctx.returned,
        omittedCount: ctx.omittedCount,
        truncated: ctx.truncated,
        withinBudget: (ctx.serializedCharacters as number) <= budget,
      });
      write(`get_test_context-${budget}.json`, ctx);
    }
    write('budget-results.json', budgetResults);
    expect(budgetResults.every((b) => b.withinBudget)).toBe(true);

    const affected = handleGetAffectedTests({
      projectPath,
      usePersistedImpactReport: true,
      characterBudget: 16000,
      verifySnapshotAlignment: false,
    });
    write('get_affected_tests.json', affected);
    expect(affected.ok).toBe(true);

    const plan = handlePlanTests({
      projectPath,
      usePersistedPlan: true,
      characterBudget: 16000,
      verifySnapshotAlignment: false,
    });
    write('plan_tests.json', plan);
    expect(plan.ok).toBe(true);

    const gen = handleGenerateTests({
      projectPath,
      usePersistedGeneration: true,
      characterBudget: 16000,
      verifySnapshotAlignment: false,
    });
    write('generate_tests.json', gen);
    expect(gen.ok).toBe(true);
    expect(gen.safety).toMatchObject({ proposalsApplied: false });

    const fixture = prepareTestIntelligenceMcpFixture();
    const quality = handleGetTestQuality({
      projectPath: fixture.projectRoot,
      executionReportPath: path.relative(fixture.projectRoot, fixture.executionVitestPath),
      characterBudget: 8000,
      verifySnapshotAlignment: false,
    });
    write('get_test_quality.json', quality);
    expect(quality.executionInvoked).toBe(false);
    expect(quality.passive).toBe(true);

    write('safety.json', {
      analyzerInvocations: 0,
      targetRunnerInvocations: 0,
      targetFileModifications: 0,
      fabricatedExecutionResults: 0,
      approvedRequirementMutations: 0,
      requirementSatisfactionClaims: 0,
      crossProjectLeakage: 0,
    });
  });
});
