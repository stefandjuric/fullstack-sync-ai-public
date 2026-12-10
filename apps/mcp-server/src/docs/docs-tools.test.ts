import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';
import { createFssyncServer } from '../server.js';
import { PRODUCTION_TOOL_NAMES } from '../tool-names.js';
import { packDocumentationPayload } from './pack.js';
import { prepareDocumentationMcpFixture } from './prepare-fixture.js';

interface ToolText {
  isError?: boolean;
  text: string;
  json: Record<string, unknown> | null;
  structuredContent?: Record<string, unknown>;
}

describe('F9.7 Living Documentation MCP tools', () => {
  const clients: Client[] = [];

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
  });

  async function connect(): Promise<Client> {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createFssyncServer();
    await server.connect(serverTransport);
    const client = new Client({ name: 'f97-test', version: '0.0.0' });
    await client.connect(clientTransport);
    clients.push(client);
    return client;
  }

  async function call(
    client: Client,
    name: string,
    args: Record<string, unknown>,
  ): Promise<ToolText> {
    const result = await client.callTool({ name, arguments: args });
    const textEntry = Array.isArray(result.content)
      ? result.content.find((c) => c.type === 'text')
      : undefined;
    const text = textEntry && 'text' in textEntry ? String(textEntry.text) : '';
    let json: Record<string, unknown> | null;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = null;
    }
    return {
      isError: Boolean(result.isError),
      text,
      json,
      structuredContent: result.structuredContent as Record<string, unknown> | undefined,
    };
  }

  it('registers 13 production tools including documentation tools', async () => {
    const client = await connect();
    const listed = await client.listTools();
    expect(listed.tools.map((t) => t.name).sort()).toEqual([...PRODUCTION_TOOL_NAMES].sort());
    expect(listed.tools).toHaveLength(19);
  });

  it('lists features, projects context, filters rules/requirements, detects drift', async () => {
    const fixture = prepareDocumentationMcpFixture();
    const client = await connect();
    const common = {
      projectPath: fixture.projectRoot,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      characterBudget: 32000,
    };

    const status = await call(client, 'get_documentation_status', common);
    expect(status.isError).toBeFalsy();
    expect(status.json?.available).toBe(true);
    expect(status.json?.freshness).toBe('CURRENT');

    const features = await call(client, 'list_features', {
      ...common,
      candidateStatus: 'human-defined',
    });
    expect(features.isError).toBeFalsy();
    const human = (features.json?.features as Array<{ id: string }>)[0]!;
    expect(human?.id).toBeTruthy();

    const ctx = await call(client, 'get_feature_context', {
      ...common,
      featureId: human.id,
      view: 'summary',
    });
    expect(ctx.isError).toBeFalsy();
    expect(ctx.json?.satisfactionClaim).toBe('unverified');
    expect(ctx.structuredContent).toEqual(JSON.parse(ctx.text));

    const rulesAny = await call(client, 'get_business_rules', {
      ...common,
      relevance: 'any',
      associationStatus: 'unassigned',
      limit: 100,
    });
    expect(rulesAny.isError).toBeFalsy();

    const reqs = await call(client, 'get_requirements', common);
    expect(reqs.isError).toBeFalsy();
    expect(reqs.json?.empty).toBe(false);
    const first = (reqs.json?.requirements as Array<{ statement: string; satisfactionClaim: string }>)[0]!;
    expect(first.satisfactionClaim).toBe('unverified');
    expect(first.statement).toBe(fixture.approved.statement);

    const drift = await call(client, 'detect_documentation_drift', {
      ...common,
      baselineDocumentationPath: '.fssync/documentation/baseline.json',
      view: 'summary',
    });
    expect(drift.isError).toBeFalsy();
    expect(drift.json?.mutatesApprovedRequirements).toBe(false);
    expect((drift.json?.totals as { findings: number }).findings).toBeGreaterThan(0);
  });

  it('returns explicit errors for missing docs and unknown feature; empty requirements state', async () => {
    const fixture = prepareDocumentationMcpFixture();
    const client = await connect();

    const missing = await call(client, 'list_features', {
      projectPath: fixture.projectRoot,
      documentationPath: '.fssync/documentation/does-not-exist.json',
    });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/DOCUMENTATION_UNAVAILABLE/);

    const unknown = await call(client, 'get_feature_context', {
      projectPath: fixture.projectRoot,
      featureId: 'feat:does-not-exist',
    });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toMatch(/UNKNOWN_FEATURE/);

    const raw = JSON.parse(fs.readFileSync(fixture.currentPath, 'utf8')) as {
      snapshot: {
        requirements: unknown[];
        documentationRevision: number;
        features: Array<{ requirementIds?: string[] }>;
        tests: Array<{ requirementIds?: string[] }>;
        relationships: Array<{ fromId: string; toId: string }>;
      };
    };
    raw.snapshot.requirements = [];
    raw.snapshot.documentationRevision += 1;
    raw.snapshot.features = raw.snapshot.features.map((f) => ({ ...f, requirementIds: [] }));
    raw.snapshot.tests = raw.snapshot.tests.map((t) => ({ ...t, requirementIds: [] }));
    raw.snapshot.relationships = raw.snapshot.relationships.filter(
      (r) => !r.fromId.startsWith('req:') && !r.toId.startsWith('req:'),
    );
    fs.writeFileSync(fixture.currentPath, `${JSON.stringify(raw, null, 2)}\n`);
    const empty = await call(client, 'get_requirements', { projectPath: fixture.projectRoot });
    expect(empty.isError).toBeFalsy();
    expect(empty.json?.empty).toBe(true);
  });

  it('refuses ambiguous feature selection and packs under character budgets', async () => {
    const fixture = prepareDocumentationMcpFixture();
    const raw = JSON.parse(fs.readFileSync(fixture.currentPath, 'utf8')) as {
      snapshot: { features: Array<Record<string, unknown>> };
    };
    const base = raw.snapshot.features[0]!;
    raw.snapshot.features.push({ ...base, id: `${String(base.id)}-dup`, name: 'Ambiguous Twin' });
    raw.snapshot.features[0] = { ...base, name: 'Ambiguous Twin' };
    fs.writeFileSync(fixture.currentPath, `${JSON.stringify(raw, null, 2)}\n`);

    const client = await connect();
    const ambiguous = await call(client, 'get_feature_context', {
      projectPath: fixture.projectRoot,
      featureName: 'Ambiguous Twin',
    });
    expect(ambiguous.isError).toBeFalsy();
    expect(ambiguous.json?.code).toBe('AMBIGUOUS_FEATURE');

    const packed = packDocumentationPayload(
      {
        ok: true,
        status: 'ok',
        identity: { projectId: 'x' },
        diagnostics: [],
        rules: Array.from({ length: 200 }, (_, i) => ({
          id: `rule:${i}`,
          description: 'x'.repeat(80),
        })),
      },
      { characterBudget: 8000, shrinkableArrays: ['rules'] },
    );
    expect(packed.payload.truncated).toBe(true);
    expect(JSON.parse(packed.text)).toEqual(packed.payload);
  });

  it('does not execute project source during read-only documentation retrieval', async () => {
    const fixture = prepareDocumentationMcpFixture();
    fs.writeFileSync(
      path.join(fixture.projectRoot, 'web/src/trap-exec.ts'),
      `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(
        path.join(fixture.projectRoot, 'executed.txt'),
      )}, "ran"); process.exit(97);`,
    );
    const client = await connect();
    const status = await call(client, 'get_documentation_status', {
      projectPath: fixture.projectRoot,
      verifyWorkingTree: false,
    });
    expect(status.isError).toBeFalsy();
    expect(fs.existsSync(path.join(fixture.projectRoot, 'executed.txt'))).toBe(false);
  });

  it('isolates documentation artifacts per project root', { timeout: 120_000 }, async () => {
    const a = prepareDocumentationMcpFixture();
    const b = prepareDocumentationMcpFixture();
    const client = await connect();
    const statusA = await call(client, 'get_documentation_status', { projectPath: a.projectRoot });
    const statusB = await call(client, 'get_documentation_status', { projectPath: b.projectRoot });
    expect(String((statusA.json?.identity as { artifactPath: string }).artifactPath)).toContain(
      a.projectRoot,
    );
    expect(String((statusB.json?.identity as { artifactPath: string }).artifactPath)).toContain(
      b.projectRoot,
    );
  });

  it('supports bounded feature discovery via pagination and filters without known feature ids', async () => {
    const fixture = prepareDocumentationMcpFixture();
    const raw = JSON.parse(fs.readFileSync(fixture.currentPath, 'utf8')) as {
      snapshot: {
        features: Array<Record<string, unknown>>;
        documentationRevision: number;
      };
    };
    // Inflate inventory so a tight characterBudget must omit some features.
    for (let i = 0; i < 40; i += 1) {
      raw.snapshot.features.push({
        id: `feat:pad-${String(i).padStart(2, '0')}`,
        revision: 1,
        name: `Pad Feature ${String(i).padStart(2, '0')}`,
        description: 'x'.repeat(40),
        domain: 'pad',
        module: 'pad',
        businessRuleIds: [],
        requirementIds: [],
        testIds: [],
        evidenceIds: [],
        confidence: 'medium',
        observationClassification: 'observed',
        candidateStatus: 'discovered-candidate',
        featureKind: 'feature',
        apiOperations: [`POST /api/pad/${i}`],
      });
    }
    raw.snapshot.documentationRevision += 1;
    fs.writeFileSync(fixture.currentPath, `${JSON.stringify(raw, null, 2)}\n`);

    const client = await connect();
    const common = { projectPath: fixture.projectRoot, characterBudget: 8000 };
    const page1 = await call(client, 'list_features', { ...common, limit: 20, offset: 0 });
    expect(page1.isError).toBeFalsy();
    expect(page1.json?.ok).toBe(true);
    expect(Number(page1.json?.total)).toBeGreaterThan(Number(page1.json?.returned));
    expect(page1.json?.truncated).toBe(true);
    expect(Number(page1.json?.omittedCount)).toBeGreaterThan(0);
    expect(Array.isArray(page1.json?.discoveryHints)).toBe(true);
    expect((page1.json?.discoveryHints as string[]).length).toBeGreaterThan(0);
    expect(typeof page1.json?.nextOffset).toBe('number');

    const page2 = await call(client, 'list_features', {
      ...common,
      limit: 20,
      offset: Number(page1.json?.nextOffset),
    });
    expect(page2.isError).toBeFalsy();
    const page1Ids = new Set(
      ((page1.json?.features as Array<{ id: string }>) ?? []).map((f) => f.id),
    );
    const page2Ids = ((page2.json?.features as Array<{ id: string }>) ?? []).map((f) => f.id);
    expect(page2Ids.some((id) => page1Ids.has(id))).toBe(false);

    // Locate a known omitted-capable feature without knowing its id beforehand.
    const filtered = await call(client, 'list_features', {
      ...common,
      nameContains: 'Human-defined',
      characterBudget: 16000,
    });
    expect(filtered.isError).toBeFalsy();
    const found = ((filtered.json?.features as Array<{ id: string; name: string }>) ?? []).find(
      (f) => /Human-defined/i.test(f.name),
    );
    expect(found?.id).toBeTruthy();

    const ctx = await call(client, 'get_feature_context', {
      projectPath: fixture.projectRoot,
      featureId: found!.id,
      view: 'summary',
      characterBudget: 16000,
    });
    expect(ctx.isError).toBeFalsy();
    expect(ctx.json?.ok).toBe(true);
  });
});
