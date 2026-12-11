#!/usr/bin/env node
/**
 * F15-R1 research-only authentic SAP CAP MCP feasibility probe.
 * Public-safe documentation search only. Does not call search_model.
 * Not imported by production CLI/MCP.
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../../..');
const clientRoot = path.join(
  root,
  'apps/mcp-server/node_modules/@modelcontextprotocol/client',
);

async function main() {
  const { Client } = await import(pathToFileURL(path.join(clientRoot, 'dist/index.mjs')).href);
  const { StdioClientTransport } = await import(
    pathToFileURL(path.join(clientRoot, 'dist/stdio.mjs')).href
  );

  const pin = '@cap-js/mcp-server@0.1.0';
  const offline = process.env.F15_R1_SAP_MCP_OFFLINE === 'true';
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    USER: process.env.USER,
    LANG: process.env.LANG,
    npm_config_cache: process.env.npm_config_cache,
  };
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith('CDS_MCP_') && v !== undefined) env[k] = v;
  }
  if (offline) env.CDS_MCP_OFFLINE = 'true';

  const started = Date.now();
  const transport = new StdioClientTransport({
    command: 'npx',
    args: ['-y', pin],
    env,
    stderr: 'pipe',
  });

  const client = new Client({ name: 'f15-r1-sap-feasibility', version: '0.0.0' });
  const result = {
    iteration: 'F15-R1',
    provider: pin,
    researchedCommit: '657bd80c808d4b611fa8bb29da950df88f57930b',
    offlineRequested: offline,
    measuredAt: new Date().toISOString(),
    hardware: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
    },
    steps: {},
  };

  try {
    await client.connect(transport);
    result.steps.connect = { ok: true, ms: Date.now() - started };
    const version = client.getServerVersion();
    result.steps.initialize = {
      ok: true,
      serverName: version?.name,
      serverVersion: version?.version,
    };

    const listedStarted = Date.now();
    const listed = await client.listTools();
    result.steps.toolDiscovery = {
      ok: true,
      ms: Date.now() - listedStarted,
      tools: listed.tools.map((t) => ({
        name: t.name,
        descriptionChars: (t.description ?? '').length,
      })),
    };

    const allowlist = ['search_docs'];
    const approved = listed.tools.filter((t) => allowlist.includes(t.name));
    result.steps.allowlist = {
      ok: approved.length === 1,
      approved: approved.map((t) => t.name),
      rejectedPresent: listed.tools
        .filter((t) => !allowlist.includes(t.name))
        .map((t) => t.name),
    };

    if (!approved.some((t) => t.name === 'search_docs')) {
      result.status = 'BLOCKED';
      result.reason = 'search_docs tool missing';
      console.log(JSON.stringify(result, null, 2));
      await client.close();
      process.exit(2);
    }

    const callStarted = Date.now();
    const call = await Promise.race([
      client.callTool({
        name: 'search_docs',
        arguments: {
          query: 'how to add an authorization @restrict annotation in CAP Node.js',
          maxResults: 2,
        },
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('TIMEOUT_SEARCH_DOCS_60000')), 60_000),
      ),
    ]);

    const text = call.content?.[0]?.type === 'text' ? call.content[0].text : '';
    result.steps.searchDocs = {
      ok: !call.isError,
      ms: Date.now() - callStarted,
      isError: Boolean(call.isError),
      resultChars: text.length,
      resultBytes: Buffer.byteLength(text, 'utf8'),
      preview: text.slice(0, 240),
      containsSecretSentinel: text.includes('SECRET_SENTINEL_DO_NOT_LEAK'),
    };

    result.status = result.steps.searchDocs.ok ? 'VERIFIED' : 'PARTIAL';
    result.totalMs = Date.now() - started;
    console.log(JSON.stringify(result, null, 2));
    await client.close();
    process.exit(result.status === 'VERIFIED' ? 0 : 1);
  } catch (error) {
    result.status = 'BLOCKED';
    result.error = error instanceof Error ? error.message : String(error);
    result.totalMs = Date.now() - started;
    console.log(JSON.stringify(result, null, 2));
    try {
      await client.close();
    } catch {
      // ignore cleanup errors
    }
    process.exit(2);
  }
}

main();
