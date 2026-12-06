import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { discoverProject } from './discovery.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix = 'fssync-disc-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

const VALID_OPENAPI = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Sample', version: '1.0.0' },
  paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
});

function writeReactApp(root: string): void {
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'web', dependencies: { react: '^19.0.0' }, devDependencies: { typescript: '^5.0.0' } }),
  );
  fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { noEmit: true } }));
  fs.writeFileSync(path.join(root, 'src/App.tsx'), 'export const App = () => null;\n');
}

describe('F7.2 discoverProject', () => {
  it('1. confirms a single React frontend project + OpenAPI artifact', () => {
    const root = makeTempDir();
    writeReactApp(root);
    fs.writeFileSync(path.join(root, 'openapi.json'), VALID_OPENAPI);
    const res = discoverProject(root);
    expect(res.status).toBe('confirmed');
    expect(res.isMonorepo).toBe(false);
    expect(res.frontendCandidates).toHaveLength(1);
    expect(res.openapiCandidates).toHaveLength(1);
    expect(res.suggestedConfig).toEqual({
      frontend: { root: '.', tsconfig: './tsconfig.json' },
      backend: { openapi: './openapi.json' },
      output: { format: 'console' },
    });
  });

  it('2. detects frontend + ASP.NET Core backend context markers without claiming C# AST analysis', () => {
    const root = makeTempDir();
    writeReactApp(path.join(root, 'apps/web'));
    fs.mkdirSync(path.join(root, 'apps/api'), { recursive: true });
    fs.writeFileSync(path.join(root, 'apps/api/Demo.Api.csproj'), '<Project Sdk="Microsoft.NET.Sdk.Web" />');
    fs.writeFileSync(path.join(root, 'Demo.sln'), '');
    fs.writeFileSync(path.join(root, 'apps/api/openapi.json'), VALID_OPENAPI);

    const res = discoverProject(root);
    expect(res.status).toBe('confirmed');
    expect(res.isMonorepo).toBe(true);
    expect(res.backendContextMarkers.some((m) => m.kind === 'aspnet-csproj')).toBe(true);
    expect(res.backendContextMarkers.some((m) => m.kind === 'dotnet-sln')).toBe(true);
    expect(res.suggestedConfig?.frontend.root).toBe('./apps/web');
    expect(res.suggestedConfig?.backend.openapi).toBe('./apps/api/openapi.json');
  });

  it('3. detects monorepo workspace manifests cleanly', () => {
    const root = makeTempDir();
    fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n');
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'mono', private: true, workspaces: ['apps/*'] }));
    writeReactApp(path.join(root, 'apps/portal'));
    fs.writeFileSync(path.join(root, 'contracts/openapi.json').replace('contracts/', ''), VALID_OPENAPI);

    const res = discoverProject(root);
    expect(res.isMonorepo).toBe(true);
    expect(res.workspaceManifests).toContain('pnpm-workspace.yaml');
    expect(res.workspaceManifests).toContain('package.json#workspaces');
    expect(res.status).toBe('confirmed');
  });

  it('4. reports ambiguous instead of silently guessing when multiple frontend roots exist', () => {
    const root = makeTempDir();
    writeReactApp(path.join(root, 'apps/web'));
    writeReactApp(path.join(root, 'apps/admin'));
    fs.writeFileSync(path.join(root, 'openapi.json'), VALID_OPENAPI);

    const res = discoverProject(root);
    expect(res.status).toBe('ambiguous');
    expect(res.frontendCandidates).toHaveLength(2);
    expect(res.suggestedConfig).toBeUndefined();
    expect(res.guidance.join(' ')).toMatch(/Multiple frontend roots/);
  });

  it('5. reports ambiguous instead of silently guessing when multiple OpenAPI artifacts exist', () => {
    const root = makeTempDir();
    writeReactApp(root);
    fs.writeFileSync(path.join(root, 'openapi-v1.json'), VALID_OPENAPI);
    fs.writeFileSync(path.join(root, 'openapi-v2.json'), VALID_OPENAPI);

    const res = discoverProject(root);
    expect(res.status).toBe('ambiguous');
    expect(res.openapiCandidates).toHaveLength(2);
    expect(res.suggestedConfig).toBeUndefined();
    expect(res.guidance.join(' ')).toMatch(/Multiple OpenAPI/);
  });

  it('6. reports incomplete when OpenAPI is missing and flags invalid Swagger 2.0 / malformed OpenAPI', () => {
    const root = makeTempDir();
    writeReactApp(root);
    fs.writeFileSync(path.join(root, 'swagger.json'), JSON.stringify({ swagger: '2.0', paths: {} }));

    const res = discoverProject(root);
    expect(res.status).toBe('incomplete');
    expect(res.openapiCandidates).toHaveLength(0);
    expect(res.invalidOpenApiCandidates).toHaveLength(1);
    expect(res.invalidOpenApiCandidates[0]!.reason).toMatch(/Swagger 2\.0/);
  });

  it('7. surfaces invalid existing fssync.config.json without crashing discovery', () => {
    const root = makeTempDir();
    writeReactApp(root);
    fs.writeFileSync(path.join(root, 'openapi.json'), VALID_OPENAPI);
    fs.writeFileSync(path.join(root, 'fssync.config.json'), '{ invalid json');

    const res = discoverProject(root);
    expect(res.existingConfigPath).toBe('fssync.config.json');
    expect(res.existingConfigValid).toBe(false);
    expect(res.existingConfigError).toBeTruthy();
  });

  it('8. reports unsupported for non-React Vue/Python projects', () => {
    const vueRoot = makeTempDir();
    fs.writeFileSync(path.join(vueRoot, 'package.json'), JSON.stringify({ dependencies: { vue: '^3.0.0' } }));
    const vueRes = discoverProject(vueRoot);
    expect(vueRes.status).toBe('unsupported');
    expect(vueRes.unsupportedSignals.some((s) => s.framework.includes('Vue'))).toBe(true);

    const pyRoot = makeTempDir();
    fs.writeFileSync(path.join(pyRoot, 'pyproject.toml'), '[project]\nname = "svc"\n');
    const pyRes = discoverProject(pyRoot);
    expect(pyRes.status).toBe('unsupported');
    expect(pyRes.unsupportedSignals.some((s) => s.framework === 'Python')).toBe(true);
  });

  it('9. handles paths containing spaces and non-ASCII characters', () => {
    const base = makeTempDir();
    const root = path.join(base, 'projekat čćžšđ demo');
    fs.mkdirSync(root, { recursive: true });
    writeReactApp(path.join(root, 'klijent app'));
    fs.writeFileSync(path.join(root, 'šema-openapi.json'), VALID_OPENAPI);

    const res = discoverProject(root);
    expect(res.status).toBe('confirmed');
    expect(res.suggestedConfig?.frontend.root).toBe('./klijent app');
    expect(res.suggestedConfig?.backend.openapi).toBe('./šema-openapi.json');
  });

  it('10. excludes node_modules, dist, generated, .git, symlinks escaping root, and sensitive .env files', () => {
    const root = makeTempDir();
    const outside = makeTempDir('fssync-outside-');
    writeReactApp(path.join(outside, 'secret-app'));
    fs.writeFileSync(path.join(outside, 'openapi.json'), VALID_OPENAPI);

    writeReactApp(path.join(root, 'web'));
    fs.writeFileSync(path.join(root, 'openapi.json'), VALID_OPENAPI);
    // Decoys in excluded directories & sensitive files
    for (const excluded of ['node_modules/fake-pkg', 'dist', 'generated', '.git', 'vendor']) {
      fs.mkdirSync(path.join(root, excluded), { recursive: true });
      fs.writeFileSync(path.join(root, excluded, 'openapi.json'), VALID_OPENAPI);
    }
    fs.writeFileSync(path.join(root, '.env'), 'SECRET=12345\n');
    fs.writeFileSync(path.join(root, '.env.local'), '{"openapi":"3.0.3","paths":{}}');
    fs.symlinkSync(outside, path.join(root, 'escape-link'), 'dir');

    const res = discoverProject(root);
    expect(res.status).toBe('confirmed');
    expect(res.frontendCandidates).toHaveLength(1);
    expect(res.openapiCandidates).toHaveLength(1);
    expect(res.openapiCandidates[0]!.path).toBe('openapi.json');
  });
});
