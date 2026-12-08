import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runDoctor } from './doctor.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('F7.5 runDoctor', () => {
  it('passes cleanly on a valid configured project and warns when experimental MCP mode is enabled', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-doctor-ok-'));
    tempDirs.push(root);
    fs.mkdirSync(path.join(root, 'web/src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'web/tsconfig.json'), '{"compilerOptions":{"noEmit":true}}');
    fs.writeFileSync(path.join(root, 'web/src/App.tsx'), 'export const App = () => null;\n');
    fs.writeFileSync(
      path.join(root, 'openapi.json'),
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Test', version: '1.0.0' },
        paths: { '/api/ping': { get: { responses: { '200': { description: 'ok' } } } } },
      }),
    );
    fs.writeFileSync(
      path.join(root, 'fssync.config.json'),
      JSON.stringify({
        frontend: { root: './web', tsconfig: './web/tsconfig.json' },
        backend: { openapi: './openapi.json' },
      }),
    );

    const stable = runDoctor({ projectRoot: root });
    expect(stable.ok).toBe(true);
    expect(stable.canScan).toBe(true);
    expect(stable.summary.error).toBe(0);
    expect(stable.summary.warn).toBe(0);

    // Experimental opt-in surfaces a non-blocking warning
    fs.writeFileSync(
      path.join(root, 'fssync.config.json'),
      JSON.stringify({
        frontend: { root: './web', tsconfig: './web/tsconfig.json' },
        backend: { openapi: './openapi.json' },
        mcp: { mode: 'experimental-adaptive-graph-first', experimentalTools: true },
      }),
    );
    const exp = runDoctor({ projectRoot: root });
    expect(exp.ok).toBe(true);
    expect(exp.canScan).toBe(true);
    expect(exp.summary.warn).toBe(1);
    expect(exp.checks.some((c) => c.id === 'experimental-config' && c.status === 'warn')).toBe(true);
  });

  it('reports actionable structured errors for missing config, missing OpenAPI, and malformed OpenAPI without crashing', () => {
    const missingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-doctor-missing-'));
    tempDirs.push(missingDir);
    const rMissing = runDoctor({ projectRoot: missingDir });
    expect(rMissing.ok).toBe(false);
    expect(rMissing.canScan).toBe(false);
    expect(rMissing.checks.some((c) => c.id === 'config-missing' && !c.canContinue)).toBe(true);

    fs.mkdirSync(path.join(missingDir, 'web/src'), { recursive: true });
    fs.writeFileSync(path.join(missingDir, 'web/src/index.ts'), 'export const x = 1;\n');
    fs.writeFileSync(path.join(missingDir, 'openapi.json'), '{ malformed');
    fs.writeFileSync(
      path.join(missingDir, 'fssync.config.json'),
      JSON.stringify({ frontend: { root: './web' }, backend: { openapi: './openapi.json' } }),
    );
    const rBadOa = runDoctor({ projectRoot: missingDir, debug: true });
    expect(rBadOa.ok).toBe(false);
    expect(rBadOa.canScan).toBe(false);
    const oaCheck = rBadOa.checks.find((c) => c.id === 'openapi-parse');
    expect(oaCheck?.status).toBe('error');
    expect(oaCheck?.resolution).toMatch(/OpenAPI 3\.x JSON/);
  });
});
