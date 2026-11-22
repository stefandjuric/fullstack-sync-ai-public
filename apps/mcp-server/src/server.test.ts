import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { InMemoryTransport } from '@modelcontextprotocol/client';
import { scanProject, loadConfig } from '@fssync/core';
import { afterEach, describe, expect, it } from 'vitest';
import { boundOutput } from './limits.js';
import { createFssyncServer } from './server.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const validRoot = path.join(repoRoot, 'fixtures/valid-project');
const brokenRoot = path.join(repoRoot, 'fixtures/broken-project');
const serverEntry = path.join(repoRoot, 'apps/mcp-server/dist/main.js');

interface ToolText {
  isError?: boolean;
  text: string;
  json: Record<string, unknown> | null;
}

describe('MCP server', () => {
  const clients: Client[] = [];

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.close()));
  });

  it('lists the scanner tools', async () => {
    const client = await connect();
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name).sort()).toEqual([
      'get_contract_operation',
      'get_findings',
      'get_scan_summary',
      'scan_project',
    ]);
  });

  it('scans a project without writing a report and matches the core scanner', async () => {
    const before = fingerprint(validRoot);
    const client = await connect();
    const result = await call(client, 'scan_project', { projectPath: validRoot });
    expect(result.isError).toBeFalsy();
    expect(result.json?.ok).toBe(true);
    expect(result.json?.schemaVersion).toBe('1.1.0');
    const report = scanProject({
      projectRoot: validRoot,
      config: loadConfig(path.join(validRoot, 'fssync.config.json')),
    });
    expect(result.json?.summary).toEqual(report.summary);
    expect(result.json?.findings).toEqual([]);
    expect(fingerprint(validRoot)).toBe(before);
    expect(fs.existsSync(path.join(validRoot, 'fssync-report.json'))).toBe(false);
  });

  it('filters findings from the latest scan', async () => {
    const client = await connect();
    await call(client, 'scan_project', { projectPath: brokenRoot });
    const errors = await call(client, 'get_findings', { severity: 'error', limit: 100 });
    const unresolved = await call(client, 'get_findings', { ruleId: 'UNRESOLVED_CALL' });
    const limited = await call(client, 'get_findings', { limit: 1 });
    const errorFindings = errors.json?.findings as Array<{ severity: string; ruleId: string }>;
    const unresolvedFindings = unresolved.json?.findings as Array<{
      ruleId: string;
      evidence: string[];
    }>;
    expect(errorFindings.length).toBeGreaterThan(0);
    expect(errorFindings.every((finding) => finding.severity === 'error')).toBe(true);
    expect(errorFindings.some((finding) => finding.ruleId === 'HTTP_METHOD_MISMATCH')).toBe(true);
    expect(unresolvedFindings).toHaveLength(1);
    expect(unresolvedFindings[0]?.evidence.length).toBeGreaterThan(0);
    expect(limited.json?.returned).toBe(1);
    expect(limited.json?.truncated).toBe(true);
    expect(fs.existsSync(path.join(brokenRoot, 'apps/web/src/scanner-executed.txt'))).toBe(false);
    expect(fs.existsSync(path.join(brokenRoot, 'ran.txt'))).toBe(false);
  });

  it('returns a normalized operation and refuses to include a bearer token', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: {
          '/api/items': {
            get: {
              operationId: 'listItems',
              parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }],
              responses: {
                '200': {
                  description: 'ok',
                  content: {
                    'application/json': {
                      schema: { type: 'string', enum: ['Bearer secret-token-value'] },
                    },
                  },
                },
              },
            },
          },
        },
      },
      source: 'export function load() { return fetch("/api/items"); }\n',
    });
    const client = await connect();
    await call(client, 'scan_project', { projectPath: root });
    const operation = await call(client, 'get_contract_operation', {
      method: 'get',
      path: '/api/items',
    });
    expect(operation.json?.found).toBe(true);
    const body = JSON.stringify(operation.json);
    expect(body).toContain('listItems');
    expect(body).toContain('requestSchema');
    expect(body).toContain('responseSchema');
    expect(body).toContain('"name":"q"');
    expect(body).not.toContain('secret-token-value');
    expect(body).toContain('[redacted]');
  });

  it('reports scan summary counts and duration', async () => {
    const client = await connect();
    await call(client, 'scan_project', { projectPath: validRoot });
    const summary = await call(client, 'get_scan_summary', {});
    expect(summary.json).toMatchObject({
      scanned: true,
      callsDetected: 6,
      callsMatched: 6,
      callsUnresolved: 0,
      errors: 0,
      warnings: 0,
    });
    expect(summary.json?.requestBodiesChecked).toEqual(expect.any(Number));
    expect(summary.json?.responseSchemasChecked).toEqual(expect.any(Number));
    expect(summary.json?.durationMs).toEqual(expect.any(Number));
  });

  it('rejects a missing project, a file path, and a missing config', async () => {
    const client = await connect();
    const missing = await call(client, 'scan_project', {
      projectPath: path.join(os.tmpdir(), 'fssync-mcp-missing-project'),
    });
    const filePath = await call(client, 'scan_project', {
      projectPath: path.join(validRoot, 'openapi.json'),
    });
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-noconfig-'));
    const noConfig = await call(client, 'scan_project', { projectPath: empty });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/does not exist/);
    expect(filePath.isError).toBe(true);
    expect(filePath.text).toMatch(/not a directory/);
    expect(noConfig.isError).toBe(true);
    expect(noConfig.text).toMatch(/Config not found/);
  });

  it('does not read a .env config', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-env-'));
    const secret = 'super-secret-mcp-value';
    fs.writeFileSync(path.join(root, '.env'), `TOKEN=${secret}\n`);
    const client = await connect();
    const result = await call(client, 'scan_project', {
      projectPath: root,
      configPath: '.env',
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/sensitive file/);
    expect(result.text).not.toContain(secret);
  });

  it('reports that no scan has been performed', async () => {
    const client = await connect();
    const findings = await call(client, 'get_findings', {});
    const summary = await call(client, 'get_scan_summary', {});
    const operation = await call(client, 'get_contract_operation', {
      method: 'GET',
      path: '/api/items',
    });
    expect(findings.isError).toBe(true);
    expect(findings.text).toMatch(/No scan has been performed/);
    expect(summary.isError).toBe(true);
    expect(summary.text).toMatch(/No scan has been performed/);
    expect(operation.isError).toBe(true);
    expect(operation.text).toMatch(/No scan has been performed/);
  });

  it('caps tool output', async () => {
    const client = await connect({ maxOutputChars: 400 });
    const result = await call(client, 'scan_project', { projectPath: brokenRoot });
    expect(result.text.length).toBeLessThanOrEqual(400);
    expect(result.json?.truncated).toBe(true);
    const direct = boundOutput(
      {
        ok: true,
        findings: Array.from({ length: 20 }, (_, index) => ({ index, text: 'x'.repeat(80) })),
      },
      200,
    );
    expect(direct.text.length).toBeLessThanOrEqual(200);
    expect(direct.payload.truncated).toBe(true);
  });

  it('does not modify scanned source', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      },
      source: 'export function load() { return fetch("/api/items"); }\n',
    });
    const before = fingerprint(root);
    const source = fs.readFileSync(path.join(root, 'web/src/api.ts'), 'utf8');
    const client = await connect();
    await call(client, 'scan_project', { projectPath: root });
    expect(fingerprint(root)).toBe(before);
    expect(fs.readFileSync(path.join(root, 'web/src/api.ts'), 'utf8')).toBe(source);
  });

  it('speaks MCP over stdio without writing logs to stdout', async () => {
    const captured = await captureInitializeStdout();
    expect(captured.stderr).toBe('');
    expect(captured.stdout.startsWith('{')).toBe(true);
    const lines = captured.stdout.split('\n').filter((line) => line.length > 0);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const message = JSON.parse(line) as { jsonrpc?: string };
      expect(message.jsonrpc).toBe('2.0');
    }

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverEntry],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'fssync-stdio', version: '0.0.0' });
    clients.push(client);
    await client.connect(transport);
    const listed = await client.listTools();
    expect(listed.tools).toHaveLength(4);
    await client.close();
  });

  async function connect(options?: { maxOutputChars?: number }): Promise<Client> {
    const server = createFssyncServer(options);
    const client = new Client({ name: 'fssync-test', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
    clients.push(client);
    return client;
  }
});

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolText> {
  const result = await client.callTool({ name, arguments: args });
  const block = result.content[0];
  const text = block && block.type === 'text' ? block.text : '';
  let json: Record<string, unknown> | null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = null;
  }
  return { ...(result.isError ? { isError: true } : {}), text, json };
}

function writeMiniProject(input: { openapi: unknown; source: string }): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-mini-'));
  fs.mkdirSync(path.join(root, 'web/src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'openapi.json'), JSON.stringify(input.openapi));
  fs.writeFileSync(
    path.join(root, 'fssync.config.json'),
    JSON.stringify({ frontend: { root: './web' }, backend: { openapi: './openapi.json' } }),
  );
  fs.writeFileSync(path.join(root, 'web/src/api.ts'), input.source);
  fs.writeFileSync(
    path.join(root, 'web/tsconfig.json'),
    JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', jsx: 'react-jsx', strict: true },
      include: ['src'],
    }),
  );
  return root;
}

function fingerprint(directory: string): string {
  const hash = createHash('sha256');
  const files: string[] = [];
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  walk(directory);
  for (const file of files.sort()) {
    hash.update(path.relative(directory, file));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex');
}

function captureInitializeStdout(): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverEntry], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`stdio server produced no JSON-RPC response. stderr=${stderr}`));
    }, 5000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      if (stdout.includes('\n')) {
        clearTimeout(timer);
        child.kill();
        resolve({ stdout, stderr });
      }
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'fssync-raw', version: '0.0.0' },
        },
      })}\n`,
    );
  });
}
