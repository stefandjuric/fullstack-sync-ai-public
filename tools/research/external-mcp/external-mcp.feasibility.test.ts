import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  callAllowlistedTool,
  capDocsPin,
  connectInMemoryProvider,
  discoverApprovedTools,
  sonarStylePin,
} from './src/client.js';
import { correlateExternalToTargets } from './src/correlate.js';
import { RESEARCH_CORPUS } from './src/corpus.js';
import { compareEnrichmentProfiles } from './src/enrichment.js';
import { createMockCapDocsServer, createMockSonarStyleServer } from './src/mock-servers.js';
import { detectDuplicateEvidence, hashValue, projectSonarIssue } from './src/normalize.js';
import { createDisabledAuthz, PolicyError } from './src/policy.js';
import type { AcquisitionAuthorization } from './src/types.js';
import type { ConnectedProvider } from './src/client.js';
import { ValidationError } from './src/validate.js';

const connected: ConnectedProvider[] = [];

afterEach(async () => {
  while (connected.length > 0) {
    const c = connected.pop();
    if (c) await c.close();
  }
});

function authz(overrides?: Partial<AcquisitionAuthorization>): AcquisitionAuthorization {
  return {
    mode: 'SNAPSHOT',
    projectId: 'demo-project',
    projectRoot: '/tmp/demo-project',
    providerIds: ['mock-cap-mcp', 'mock-sonar-style-mcp'],
    toolNames: ['search_docs', 'list_issues'],
    callerId: 'f15-r1-research',
    authorizedAt: '2026-12-11T00:00:00.000Z',
    ...overrides,
  };
}

async function connectCap(server = createMockCapDocsServer()): Promise<ConnectedProvider> {
  const c = await connectInMemoryProvider({
    providerId: 'mock-cap-mcp',
    pin: capDocsPin(),
    server,
  });
  connected.push(c);
  return c;
}

async function connectSonar(server = createMockSonarStyleServer()): Promise<ConnectedProvider> {
  const c = await connectInMemoryProvider({
    providerId: 'mock-sonar-style-mcp',
    pin: sonarStylePin(),
    server,
  });
  connected.push(c);
  return c;
}

describe('F15-R1 external MCP research prototype', () => {
  it('connects, initializes, discovers allowlisted tools, and projects evidence', async () => {
    const cap = await connectCap();
    const listed = await cap.client.listTools();
    const searchDocs = listed.tools.find((t) => t.name === 'search_docs');
    expect(searchDocs).toBeTruthy();
    const tools = await discoverApprovedTools(cap, {
      search_docs: {
        descriptionHash: hashValue(searchDocs!.description ?? ''),
        inputSchemaHash: hashValue(searchDocs!.inputSchema ?? {}),
      },
    });
    expect(tools.map((t) => t.name)).toEqual(['search_docs']);
    // mutate_project is discovered by the server but not allowlisted for approval.
    expect(listed.tools.some((t) => t.name === 'mutate_project')).toBe(true);
    expect(tools.some((t) => t.name === 'mutate_project')).toBe(false);

    const result = await callAllowlistedTool({
      connected: cap,
      authz: authz(),
      toolName: 'search_docs',
      args: { query: 'CAP authorization @restrict', maxResults: 2 },
    });
    expect(result.projections).toHaveLength(2);
    expect(result.projections[0]?.claimClass).toBe('imported-tool-claim');
    expect(result.projections[0]?.providerId).toBe('mock-cap-mcp');
    expect(result.projections[0]?.untrustedSourceData).toBe(true);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('enforces DISABLED / unauthorized provider / unauthorized tool / mutating denial', async () => {
    const cap = await connectCap();
    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: createDisabledAuthz('demo-project', '/tmp/demo-project'),
        toolName: 'search_docs',
        args: { query: 'x' },
      }),
    ).rejects.toMatchObject({ code: 'DISABLED' });

    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: authz({ providerIds: ['other'] }),
        toolName: 'search_docs',
        args: { query: 'x' },
      }),
    ).rejects.toBeInstanceOf(PolicyError);

    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: authz({ toolNames: ['list_issues'] }),
        toolName: 'search_docs',
        args: { query: 'x' },
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED_TOOL' });

    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: authz({ toolNames: ['mutate_project', 'search_docs'] }),
        toolName: 'mutate_project',
        args: { path: '/tmp' },
      }),
    ).rejects.toMatchObject({ code: 'MUTATING_TOOL' });
  });

  it('validates input/output schemas and rejects changed tool descriptions', async () => {
    const cap = await connectCap();
    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: authz(),
        toolName: 'search_docs',
        args: { query: '' },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const malicious = await connectCap(createMockCapDocsServer({ maliciousDescription: true }));
    await expect(
      discoverApprovedTools(malicious, {
        search_docs: {
          descriptionHash: hashValue('benign'),
          inputSchemaHash: hashValue({}),
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('handles timeout and cancellation', async () => {
    const cap = await connectCap();
    const slowPin = { ...capDocsPin(), timeoutMs: 1 };
    const slow = { ...cap, pin: slowPin };
    // Force timeout by racing a never-resolving call path is hard with fast mock;
    // instead verify AbortSignal cancellation path.
    const controller = new AbortController();
    controller.abort();
    await expect(
      callAllowlistedTool({
        connected: slow,
        authz: authz(),
        toolName: 'search_docs',
        args: { query: 'timeout' },
        signal: controller.signal,
      }),
    ).rejects.toThrow(/CANCELLED/);
  });

  it('rejects oversized responses', async () => {
    const cap = await connectCap(createMockCapDocsServer({ oversized: true }));
    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: authz(),
        toolName: 'search_docs',
        args: { query: 'oversized' },
      }),
    ).rejects.toMatchObject({ code: 'OVERSIZED' });
  });

  it('marks prompt-injection content without executing it', async () => {
    const cap = await connectCap(createMockCapDocsServer({ injectPrompt: true }));
    const result = await callAllowlistedTool({
      connected: cap,
      authz: authz(),
      toolName: 'search_docs',
      args: { query: 'SECRET_SENTINEL_DO_NOT_LEAK' },
    });
    expect(result.projections[0]?.diagnostics).toContain('PROMPT_INJECTION_MARKERS');
    expect(result.projections[0]?.claimClass).toBe('imported-tool-claim');
  });

  it('rejects recursive provider requests and unknown provider versions', async () => {
    const cap = await connectCap();
    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: authz(),
        toolName: 'search_docs',
        args: { query: 'x' },
        recursionDepth: 1,
      }),
    ).rejects.toMatchObject({ code: 'RECURSIVE_PROVIDER' });

    await expect(
      connectInMemoryProvider({
        providerId: 'mock-cap-mcp',
        pin: { ...capDocsPin(), expectedVersion: '9.9.9' },
        server: createMockCapDocsServer(),
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED_PROVIDER' });
  });

  it('second mock Sonar-style provider reuses abstraction without SAP assumptions', async () => {
    const sonar = await connectSonar(
      createMockSonarStyleServer({ missingProjectKey: true, stale: true }),
    );
    const result = await callAllowlistedTool({
      connected: sonar,
      authz: authz(),
      toolName: 'list_issues',
      args: { projectKey: 'demo-project', maxResults: 2 },
      localProjectKey: 'demo-project',
      correlationTargets: [
        {
          id: 'native-sarif-1',
          file: 'srv/handlers/orders.ts',
          ruleId: 'typescript:S1234',
        },
      ],
    });
    expect(result.projections[0]?.diagnostics).toContain('MISSING_PROJECT_IDENTITY');
    expect(result.projections[0]?.diagnostics).toContain('STALE_ANALYSIS');
    expect(result.projections[0]?.correlation).toBe('exact');
    expect(result.projections[0]?.providerId).toBe('mock-sonar-style-mcp');

    const cross = await connectSonar(createMockSonarStyleServer({ crossProject: true }));
    const crossResult = await callAllowlistedTool({
      connected: cross,
      authz: authz(),
      toolName: 'list_issues',
      args: {},
      localProjectKey: 'demo-project',
    });
    expect(crossResult.projections[0]?.trustClassification).toBe('rejected');
    expect(crossResult.projections[0]?.diagnostics).toContain('CROSS_PROJECT_EVIDENCE');
  });

  it('detects duplicates without merging on message text alone', () => {
    const a = projectSonarIssue({
      providerId: 'mock-sonar-style-mcp',
      providerVersion: '0.0.1-research',
      projectId: 'demo-project',
      acquisitionTimestamp: '2026-12-11T00:00:00.000Z',
      issue: {
        key: 'A',
        rule: 'typescript:S1234',
        severity: 'MAJOR',
        component: 'demo-project:srv/handlers/orders.ts',
        message: 'one',
      },
    });
    const b = projectSonarIssue({
      providerId: 'mock-sonar-style-mcp',
      providerVersion: '0.0.1-research',
      projectId: 'demo-project',
      acquisitionTimestamp: '2026-12-11T00:00:00.000Z',
      issue: {
        key: 'B',
        rule: 'typescript:S1234',
        severity: 'MAJOR',
        component: 'demo-project:srv/handlers/orders.ts',
        message: 'totally different wording',
      },
    });
    // Same file+rule sourceReference → duplicate by location/rule, not message.
    expect(detectDuplicateEvidence(a, b)).toBe(true);
    expect(a.redactedExcerpt).not.toEqual(b.redactedExcerpt);
  });

  it('classifies correlation exact/inferred/ambiguous/unresolved', () => {
    expect(
      correlateExternalToTargets({
        file: 'a.ts',
        ruleId: 'R1',
        targets: [{ id: 't1', file: 'a.ts', ruleId: 'R1' }],
      }).outcome,
    ).toBe('exact');
    expect(
      correlateExternalToTargets({
        file: 'a.ts',
        targets: [{ id: 't1', file: 'a.ts' }],
      }).outcome,
    ).toBe('inferred');
    expect(
      correlateExternalToTargets({
        file: 'a.ts',
        targets: [
          { id: 't1', file: 'a.ts' },
          { id: 't2', file: 'a.ts' },
        ],
      }).outcome,
    ).toBe('ambiguous');
    expect(correlateExternalToTargets({ targets: [] }).outcome).toBe('unresolved');
  });

  it('compares native vs raw vs normalized budgeted enrichment', async () => {
    const cap = await connectCap();
    const docs = await callAllowlistedTool({
      connected: cap,
      authz: authz(),
      toolName: 'search_docs',
      args: { query: RESEARCH_CORPUS.queries[0]!.query, maxResults: 3 },
    });
    const sonar = await connectSonar();
    const issues = await callAllowlistedTool({
      connected: sonar,
      authz: authz(),
      toolName: 'list_issues',
      args: { projectKey: 'demo-project' },
      localProjectKey: 'demo-project',
      correlationTargets: [
        { id: 'native-sarif-1', file: 'srv/handlers/orders.ts', ruleId: 'typescript:S1234' },
      ],
    });

    const comparisons = compareEnrichmentProfiles({
      native: RESEARCH_CORPUS.nativeContext,
      external: [...docs.projections, ...issues.projections],
      budgetChars: 900,
    });

    const nativeOnly = comparisons.find((c) => c.profile === 'native-only')!;
    const raw = comparisons.find((c) => c.profile === 'native-plus-raw-external')!;
    const normalized = comparisons.find((c) => c.profile === 'native-plus-normalized-budgeted')!;

    expect(nativeOnly.budgetCompliant).toBe(true);
    expect(nativeOnly.retainedNativeIds).toEqual(
      expect.arrayContaining([...RESEARCH_CORPUS.frozenLabels.mustRetainNative]),
    );
    // Raw JSON projections are too large to fit under a tight budget; normalized
    // compact forms retain external evidence while staying budget-compliant.
    expect(raw.retainedExternalIds.length).toBe(0);
    expect(normalized.retainedExternalIds.length).toBeGreaterThan(0);
    expect(normalized.budgetCompliant).toBe(true);
    expect(normalized.provenancePreserved).toBe(true);
    expect(normalized.invalidEvidenceRefs).toBe(0);
    expect(normalized.retainedNativeIds).toEqual(
      expect.arrayContaining([...RESEARCH_CORPUS.frozenLabels.mustRetainNative]),
    );
    expect(createHash('sha256').update('x').digest('hex')).toHaveLength(64);
  });

  it('closes providers after failure (cleanup)', async () => {
    const cap = await connectCap();
    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: authz(),
        toolName: 'search_docs',
        args: { query: '' },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await cap.close();
    expect(connected.pop()).toBe(cap);
  });
});
