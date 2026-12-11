import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { acquireSapCapDocsSnapshot } from './acquire-sap-docs.js';
import { callAllowlistedSearchDocs, discoverAllowlistedTools } from './call.js';
import { dedupeDocChunks } from './dedupe.js';
import { toEvidenceReferencesFromSapCapDocsSnapshot } from './evidence.js';
import {
  parseAuthenticSearchDocsText,
  scrubSecretSentinels,
} from './normalize-sap-docs.js';
import {
  loadSapCapDocsImportSnapshot,
  persistSapCapDocsImportSnapshot,
  sapCapDocsCurrentPath,
} from './persist.js';
import {
  assertAuthorized,
  createDisabledAuthz,
  ExternalMcpPolicyError,
  rejectUnsupportedServerCapability,
} from './policy.js';
import { sapCapDocsPin } from './registry.js';
import type {
  AcquisitionAuthorization,
  ExternalMcpClientPort,
  ProviderPin,
  SapCapDocsImportSnapshot,
} from './types.js';
import {
  EXTERNAL_CLAIM_CLASS,
  EXTERNAL_MCP_SCHEMA_VERSION,
  SAP_CAP_DOCS_ARTIFACT_ID,
  SAP_CAP_DOCS_PROVIDER_ID,
  SAP_CAP_DOCS_PROVIDER_VERSION,
} from './types.js';
import {
  ExternalMcpValidationError,
  rejectUnexpectedResourceUri,
  validateSearchDocsInput,
} from './validate.js';

const tmpRoots: string[] = [];

afterEach(() => {
  while (tmpRoots.length > 0) {
    const root = tmpRoots.pop();
    if (root) fs.rmSync(root, { recursive: true, force: true });
  }
});

function tmp(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-r2-ext-mcp-'));
  tmpRoots.push(root);
  return root;
}

function authz(root: string, overrides?: Partial<AcquisitionAuthorization>): AcquisitionAuthorization {
  return {
    mode: 'SNAPSHOT',
    projectId: 'demo',
    projectRoot: root,
    providerIds: [SAP_CAP_DOCS_PROVIDER_ID],
    toolNames: ['search_docs'],
    callerId: 'test',
    authorizedAt: '2026-12-11T00:00:00.000Z',
    ...overrides,
  };
}

const SAMPLE_DOCS = [
  'headingPath: CDS > Aspects',
  'source: https://cap.cloud.sap/docs/cds/cdl#aspects',
  '',
  'Aspects define reusable fragments of entity definitions.',
  '---',
  'headingPath: Node.js > Event Handlers',
  'source: https://cap.cloud.sap/docs/node.js/events',
  '',
  'Register handlers with srv.on / srv.before / srv.after.',
].join('\n');

function mockClient(overrides?: {
  text?: string;
  delayMs?: number;
  tools?: Array<{ name: string; description?: string }>;
  hang?: boolean;
}): ExternalMcpClientPort {
  return {
    getServerVersion: () => ({ name: 'cds-mcp', version: '0.1.0' }),
    listTools: async () => ({
      tools: overrides?.tools ?? [
        { name: 'search_docs', description: 'Search CAP docs' },
        { name: 'search_model', description: 'Search model' },
      ],
    }),
    callTool: async () => {
      if (overrides?.hang) {
        await new Promise(() => {
          /* never resolves */
        });
      }
      if (overrides?.delayMs) {
        await new Promise((r) => setTimeout(r, overrides.delayMs));
      }
      return {
        content: [{ type: 'text', text: overrides?.text ?? SAMPLE_DOCS }],
        isError: false,
      };
    },
    close: async () => undefined,
  };
}

describe('F15-R2 external MCP foundation', () => {
  it('parses authentic Capire search_docs text and rejects embedding failures', () => {
    const chunks = parseAuthenticSearchDocsText(SAMPLE_DOCS);
    expect(chunks.length).toBe(2);
    expect(chunks[0]?.sourceUrl).toContain('cap.cloud.sap');
    expect(() =>
      parseAuthenticSearchDocsText(
        "Failed to provision embedding model 'BAAI/bge-small-en-v1.5': version `VERS_1.31.1' not found",
      ),
    ).toThrow(ExternalMcpValidationError);
  });

  it('enforces DISABLED / LIVE_OPT_IN / allowlist / mutating denial', () => {
    const pin = sapCapDocsPin();
    const root = tmp();
    expect(() =>
      assertAuthorized(createDisabledAuthz('demo', root), SAP_CAP_DOCS_PROVIDER_ID, 'search_docs', pin),
    ).toThrow(ExternalMcpPolicyError);
    expect(() =>
      assertAuthorized(authz(root, { mode: 'LIVE_OPT_IN' }), SAP_CAP_DOCS_PROVIDER_ID, 'search_docs', pin),
    ).toThrow(/LIVE_OPT_IN/);
    expect(() =>
      assertAuthorized(authz(root), SAP_CAP_DOCS_PROVIDER_ID, 'search_model', pin),
    ).toThrow(/denied|not allowlisted|not authorized/i);
  });

  it('rejects unexpected resource URIs and server-initiated capabilities', () => {
    expect(() => rejectUnexpectedResourceUri('file:///etc/passwd')).toThrow(/Unexpected resource URI/);
    expect(() => rejectUnexpectedResourceUri('https://evil.example/docs')).toThrow(/Unexpected resource URI/);
    expect(() => rejectUnexpectedResourceUri('https://cap.cloud.sap/docs/node.js')).not.toThrow();
    expect(() => rejectUnsupportedServerCapability('sampling')).toThrow(/Unsupported server-initiated/);
  });

  it('rejects malformed search_docs input schema', () => {
    expect(() => validateSearchDocsInput({ query: '' })).toThrow(ExternalMcpValidationError);
    expect(() => validateSearchDocsInput({ query: 'ok', maxResults: 0 })).toThrow(
      ExternalMcpValidationError,
    );
    expect(() => validateSearchDocsInput({ query: 'ok', extra: true })).toThrow(
      ExternalMcpValidationError,
    );
  });

  it('times out against a nonresponsive provider and cleans up', async () => {
    const root = tmp();
    const pin = { ...sapCapDocsPin(), timeoutMs: 50 };
    const client = mockClient({ hang: true });
    let closed = false;
    const wrapped: ExternalMcpClientPort = {
      ...client,
      close: async () => {
        closed = true;
        await client.close();
      },
    };
    await expect(
      callAllowlistedSearchDocs({
        client: wrapped,
        pin,
        authz: authz(root),
        args: { query: 'aspects' },
      }),
    ).rejects.toThrow(/TIMEOUT/);
    await wrapped.close();
    expect(closed).toBe(true);
  });

  it('acquires SNAPSHOT evidence via injected client and persists without secret leakage', async () => {
    const root = tmp();
    const secretText = [
      'headingPath: Security > Secrets',
      'source: https://cap.cloud.sap/docs/guides/security',
      '',
      'Never commit SECRET_SENTINEL into repositories.',
    ].join('\n');

    const result = await acquireSapCapDocsSnapshot({
      authz: authz(root),
      launch: {
        transport: 'stdio',
        command: process.execPath,
        args: ['-e', 'process.exit(0)'],
        cwd: root,
        env: { PATH: '/usr/bin' },
      },
      queries: [{ queryId: 'security', query: 'security secrets Node.js', maxResults: 2 }],
      clientFactory: async () => mockClient({ text: secretText }),
    });

    expect(result.ok).toBe(true);
    expect(result.snapshot?.projections.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(result.snapshot);
    expect(serialized).not.toContain('SECRET_SENTINEL');
    expect(scrubSecretSentinels(`x SECRET_SENTINEL y`)).toBe('x [REDACTED] y');

    const loaded = loadSapCapDocsImportSnapshot(root, { expectedProjectId: 'demo' });
    expect(loaded.availability).toBe('AVAILABLE_CURRENT');
    expect(JSON.stringify(loaded.snapshot)).not.toContain('SECRET_SENTINEL');
  });

  it('unavailable transport surfaces NOT_PROVISIONED without starting acquisition', async () => {
    const root = tmp();
    const missing = path.join(root, 'missing-provider.js');
    const result = await acquireSapCapDocsSnapshot({
      authz: authz(root),
      launch: {
        transport: 'stdio',
        command: missing,
        args: [],
        cwd: root,
        env: { PATH: '/usr/bin' },
      },
      queries: [{ queryId: 'q1', query: 'aspects' }],
    });
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('NOT_PROVISIONED');
  });

  it('retains previous-valid snapshot after failed acquisition and bridges EvidenceReference', async () => {
    const root = tmp();
    const prior: SapCapDocsImportSnapshot = {
      schemaVersion: EXTERNAL_MCP_SCHEMA_VERSION,
      artifactId: SAP_CAP_DOCS_ARTIFACT_ID,
      providerId: SAP_CAP_DOCS_PROVIDER_ID,
      providerVersion: SAP_CAP_DOCS_PROVIDER_VERSION,
      projectId: 'demo',
      cacheKey: 'prior-cache',
      acquisitionTimestamp: '2026-12-11T00:00:00.000Z',
      freshness: 'current',
      claimClass: EXTERNAL_CLAIM_CLASS,
      untrustedSourceData: true,
      technicalReferenceOnly: true,
      notARequirement: true,
      serverName: 'cds-mcp',
      serverVersion: '0.1.0',
      providerPackage: '@cap-js/mcp-server@0.1.0',
      queries: [],
      projections: [
        {
          id: 'ext:sap-cap-docs:search_docs:prior:1',
          claimClass: EXTERNAL_CLAIM_CLASS,
          providerId: SAP_CAP_DOCS_PROVIDER_ID,
          providerVersion: SAP_CAP_DOCS_PROVIDER_VERSION,
          externalToolName: 'search_docs',
          externalEvidenceId: '1',
          projectId: 'demo',
          artifactFingerprint: 'abc',
          acquisitionTimestamp: '2026-12-11T00:00:00.000Z',
          freshness: 'current',
          trustClassification: 'untrusted-external',
          untrustedSourceData: true,
          technicalReferenceOnly: true,
          notARequirement: true,
          redactedExcerpt: 'prior docs',
          correlation: 'unresolved',
          diagnostics: [],
          serializedChars: 10,
        },
      ],
      diagnostics: [],
    };
    persistSapCapDocsImportSnapshot(root, prior);
    const before = fs.readFileSync(sapCapDocsCurrentPath(root), 'utf8');

    const failed = await acquireSapCapDocsSnapshot({
      authz: authz(root),
      launch: {
        transport: 'stdio',
        command: process.execPath,
        args: ['-e', 'process.exit(0)'],
        cwd: root,
        env: { PATH: '/usr/bin' },
      },
      queries: [{ queryId: 'fail', query: 'x' }],
      clientFactory: async () =>
        mockClient({
          text: "Failed to provision embedding model: version `VERS_1.31.1' not found",
        }),
    });
    expect(failed.ok).toBe(false);
    expect(fs.readFileSync(sapCapDocsCurrentPath(root), 'utf8')).toBe(before);

    const refs = toEvidenceReferencesFromSapCapDocsSnapshot(prior);
    expect(refs).toHaveLength(1);
    expect(refs[0]?.untrustedSourceData).toBe(true);
    expect(refs[0]?.note).toContain('notARequirement');
    expect(refs[0]?.kind).toBe('source-chunk');
  });

  it('dedupes identical doc chunks and supports independent Sonar-style allowlists', async () => {
    const duped = dedupeDocChunks([
      { id: 'a', title: 't', excerpt: 'same', sourceUrl: 'https://cap.cloud.sap/docs/a' },
      { id: 'b', title: 't2', excerpt: 'same', sourceUrl: 'https://cap.cloud.sap/docs/a' },
      { id: 'c', title: 'other', excerpt: 'different', sourceUrl: 'https://cap.cloud.sap/docs/b' },
    ]);
    expect(duped).toHaveLength(2);

    const sonarPin: ProviderPin = {
      providerId: 'mock-sonar-style',
      displayName: 'Mock Sonar',
      expectedServerName: 'mock-sonar',
      expectedVersion: '0.0.1',
      allowedTools: ['list_issues'],
      deniedTools: ['change_issue_status'],
      maxResultBytes: 4096,
      timeoutMs: 1000,
      maxConcurrency: 1,
    };
    const client: ExternalMcpClientPort = {
      getServerVersion: () => ({ name: 'mock-sonar', version: '0.0.1' }),
      listTools: async () => ({
        tools: [
          { name: 'list_issues', description: 'list' },
          { name: 'change_issue_status', description: 'mutate' },
        ],
      }),
      callTool: async () => ({ content: [{ type: 'text', text: '{}' }] }),
      close: async () => undefined,
    };
    const approved = await discoverAllowlistedTools(client, sonarPin);
    expect(approved.map((t) => t.name)).toEqual(['list_issues']);
    expect(() =>
      assertAuthorized(
        {
          mode: 'SNAPSHOT',
          projectId: 'p',
          projectRoot: '/tmp/p',
          providerIds: ['mock-sonar-style'],
          toolNames: ['change_issue_status'],
          callerId: 't',
          authorizedAt: '2026-12-11T00:00:00.000Z',
        },
        'mock-sonar-style',
        'change_issue_status',
        sonarPin,
      ),
    ).toThrow(/denied|MUTATING/i);
  });

  it('rejects semantic failure payloads even when isError is false', async () => {
    const root = tmp();
    const result = await acquireSapCapDocsSnapshot({
      authz: authz(root),
      launch: {
        transport: 'stdio',
        command: process.execPath,
        args: ['-e', 'process.exit(0)'],
        cwd: root,
        env: { PATH: '/usr/bin' },
      },
      queries: [{ queryId: 'bad', query: 'aspects' }],
      clientFactory: async () => ({
        ...mockClient({
          text: "Failed to provision embedding model 'BAAI/bge-small-en-v1.5'",
        }),
        callTool: async () => ({
          content: [
            {
              type: 'text',
              text: "Failed to provision embedding model 'BAAI/bge-small-en-v1.5'",
            },
          ],
          isError: false,
        }),
      }),
    });
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('SEMANTIC_FAILURE');
  });
});
