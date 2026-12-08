import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildProjectDependencyGraph, createProjectSourceProvider } from './index.js';

function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

describe('createProjectSourceProvider', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeRoot(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-src-prov-'));
    dirs.push(dir);
    return dir;
  }

  it('reads regular UTF-8 files with verified SHA-256 freshness and preserves LF/CRLF line mapping', () => {
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    const content = 'export function hello() {\r\n  return "world";\r\n}\r\n';
    fs.writeFileSync(path.join(root, 'src/hello.ts'), content, 'utf8');

    const provider = createProjectSourceProvider({
      projectRoot: root,
      fileHashes: { 'src/hello.ts': sha256(content) },
    });

    const res = provider.readFile('src/hello.ts');
    expect(res.status).toBe('ok');
    expect(res.lines).toEqual(['export function hello() {', '  return "world";', '}', '']);
  });

  it('detects stale snapshots when a file changes on disk or lacks an analyzed hash', () => {
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'web/src'), { recursive: true });
    const file = path.join(root, 'web/src/api.ts');
    fs.writeFileSync(file, 'export function load() {\n  return fetch("/api/items");\n}\n', 'utf8');
    fs.writeFileSync(
      path.join(root, 'openapi.json'),
      JSON.stringify({
        openapi: '3.0.3',
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      }),
    );

    const snapshot = buildProjectDependencyGraph({
      projectRoot: root,
      config: { frontend: { root: './web' }, backend: { openapi: './openapi.json' } },
    });
    expect(snapshot.fileHashes?.['web/src/api.ts']).toMatch(/^[a-f0-9]{64}$/);

    // Fresh read succeeds.
    const freshProvider = createProjectSourceProvider({
      projectRoot: root,
      fileHashes: snapshot.fileHashes,
    });
    expect(freshProvider.readFile('web/src/api.ts').status).toBe('ok');

    // Modify file on disk -> new provider must fail closed as stale and return no lines.
    fs.writeFileSync(
      file,
      '// added header\nexport function load() {\n  return fetch("/api/items");\n}\n',
      'utf8',
    );
    const staleProvider = createProjectSourceProvider({
      projectRoot: root,
      fileHashes: snapshot.fileHashes,
    });
    const staleRes = staleProvider.readFile('web/src/api.ts');
    expect(staleRes.status).toBe('stale');
    expect(staleRes.lines).toBeUndefined();

    // Unhashed file also fails closed as stale.
    fs.writeFileSync(path.join(root, 'web/src/unhashed.ts'), 'export const x = 1;\n', 'utf8');
    const unhashedRes = staleProvider.readFile('web/src/unhashed.ts');
    expect(unhashedRes.status).toBe('stale');
    expect(unhashedRes.lines).toBeUndefined();
  });

  it('rejects symlink escapes, path traversal, absolute paths, and non-regular files', () => {
    const root = makeRoot();
    const outside = makeRoot();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    const secretOutside = path.join(outside, 'outside.ts');
    fs.writeFileSync(secretOutside, 'export const leaked = true;\n', 'utf8');
    fs.symlinkSync(secretOutside, path.join(root, 'src/escape.ts'));
    fs.mkdirSync(path.join(root, 'src/subdir'));

    const provider = createProjectSourceProvider({
      projectRoot: root,
      requireFreshHash: false,
    });

    expect(provider.readFile('src/escape.ts').status).toBe('rejected-path');
    expect(provider.readFile('../outside.ts').status).toBe('rejected-path');
    expect(provider.readFile('src/../src/escape.ts').status).toBe('rejected-path');
    expect(provider.readFile('/etc/passwd').status).toBe('rejected-path');
    expect(provider.readFile('src/bad\0name.ts').status).toBe('rejected-path');
    expect(provider.readFile('src/subdir').status).toBe('rejected-path');
    expect(provider.readFile('src/missing.ts').status).toBe('missing');
  });

  it('excludes sensitive files and binary or invalid UTF-8 content', () => {
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.mkdirSync(path.join(root, '.git'), { recursive: true });
    fs.writeFileSync(path.join(root, '.env'), 'API_KEY=secret\n', 'utf8');
    fs.writeFileSync(path.join(root, '.env.local'), 'API_KEY=secret\n', 'utf8');
    fs.writeFileSync(path.join(root, '.env.example'), 'API_KEY=example\n', 'utf8');
    fs.writeFileSync(path.join(root, 'src/private.pem'), '-----BEGIN PRIVATE KEY-----\n', 'utf8');
    fs.writeFileSync(path.join(root, 'credentials.json'), '{"a":1}\n', 'utf8');
    fs.writeFileSync(path.join(root, '.git/config'), '[core]\n', 'utf8');
    fs.writeFileSync(path.join(root, 'src/bin.ts'), Buffer.from([0x00, 0x01, 0x02, 0xff]));
    fs.writeFileSync(path.join(root, 'src/badutf8.ts'), Buffer.from([0xc3, 0x28, 0x0a]));

    const provider = createProjectSourceProvider({
      projectRoot: root,
      requireFreshHash: false,
    });

    expect(provider.readFile('.env').status).toBe('rejected-sensitive');
    expect(provider.readFile('.env.local').status).toBe('rejected-sensitive');
    expect(provider.readFile('src/private.pem').status).toBe('rejected-sensitive');
    expect(provider.readFile('credentials.json').status).toBe('rejected-sensitive');
    expect(provider.readFile('.git/config').status).toBe('rejected-sensitive');
    expect(provider.readFile('.env.example').status).toBe('ok');
    expect(provider.readFile('src/bin.ts').status).toBe('rejected-binary');
    expect(provider.readFile('src/badutf8.ts').status).toBe('rejected-binary');
  });

  it('enforces per-file and cumulative read byte limits', () => {
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    const fileA = 'a'.repeat(100);
    const fileB = 'b'.repeat(100);
    const fileBig = 'c'.repeat(250);
    fs.writeFileSync(path.join(root, 'src/a.ts'), fileA, 'utf8');
    fs.writeFileSync(path.join(root, 'src/b.ts'), fileB, 'utf8');
    fs.writeFileSync(path.join(root, 'src/big.ts'), fileBig, 'utf8');

    const provider = createProjectSourceProvider({
      projectRoot: root,
      requireFreshHash: false,
      maxFileBytes: 150,
      maxTotalBytes: 150,
    });

    expect(provider.readFile('src/big.ts').status).toBe('rejected-size-limit');
    expect(provider.readFile('src/a.ts').status).toBe('ok');
    // Cached re-read of src/a.ts succeeds without double-counting total bytes.
    expect(provider.readFile('src/a.ts').status).toBe('ok');
    // Reading src/b.ts would bring total to 200 > 150 -> rejected.
    expect(provider.readFile('src/b.ts').status).toBe('rejected-size-limit');
  });

  it('rejects special files (FIFO / named pipe) without blocking', async () => {
    if (process.platform === 'win32') return;
    const { execFileSync } = await import('node:child_process');
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    const fifoPath = path.join(root, 'src/pipe.ts');
    execFileSync('mkfifo', [fifoPath]);

    const provider = createProjectSourceProvider({
      projectRoot: root,
      requireFreshHash: false,
    });

    const started = Date.now();
    const result = provider.readFile('src/pipe.ts');
    const elapsedMs = Date.now() - started;

    expect(result.status).toBe('rejected-path');
    expect(elapsedMs).toBeLessThan(1000);
  });

  it('enforces bounded reads even if a file grows between fstat and read', async () => {
    const { vi } = await import('vitest');
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    const targetPath = path.join(root, 'src/growing.ts');
    // Write 100 bytes on disk, then simulate fstat reporting 10 bytes (as if file grew right after fstat).
    fs.writeFileSync(targetPath, 'x'.repeat(100), 'utf8');

    const realStatSync = fs.statSync.bind(fs);
    const realLstatSync = fs.lstatSync.bind(fs);
    const realFstatSync = fs.fstatSync.bind(fs);

    const fakeSmallStats = (real: fs.Stats): fs.Stats =>
      Object.assign(Object.create(Object.getPrototypeOf(real)), real, { size: 10 });

    const lstatSpy = vi.spyOn(fs, 'lstatSync').mockImplementation((p, opts) => {
      const s = realLstatSync(p, opts as never) as fs.Stats;
      return String(p).endsWith('growing.ts') ? fakeSmallStats(s) : s;
    });
    const statSpy = vi.spyOn(fs, 'statSync').mockImplementation((p, opts) => {
      const s = realStatSync(p, opts as never) as fs.Stats;
      return String(p).endsWith('growing.ts') ? fakeSmallStats(s) : s;
    });
    const fstatSpy = vi.spyOn(fs, 'fstatSync').mockImplementation((fd, opts) => {
      const s = realFstatSync(fd, opts as never) as fs.Stats;
      return fakeSmallStats(s);
    });

    try {
      const provider = createProjectSourceProvider({
        projectRoot: root,
        requireFreshHash: false,
        maxFileBytes: 32,
      });
      const result = provider.readFile('src/growing.ts');
      expect(result.status).toBe('rejected-size-limit');
    } finally {
      lstatSpy.mockRestore();
      statSpy.mockRestore();
      fstatSpy.mockRestore();
    }
  });

  it('rejects symlink replacement between realpath validation and open (ELOOP)', async () => {
    const { vi } = await import('vitest');
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    const targetPath = path.join(root, 'src/swapped.ts');
    fs.writeFileSync(targetPath, 'export const ok = 1;\n', 'utf8');

    const eloop = Object.assign(new Error('ELOOP: too many symbolic links encountered'), {
      code: 'ELOOP',
    });
    const openSpy = vi.spyOn(fs, 'openSync').mockImplementationOnce(() => {
      throw eloop;
    });

    try {
      const provider = createProjectSourceProvider({
        projectRoot: root,
        requireFreshHash: false,
      });
      const result = provider.readFile('src/swapped.ts');
      expect(result.status).toBe('rejected-path');
      expect(result.reason).toContain('Symlink replacement');
    } finally {
      openSpy.mockRestore();
    }
  });

  it('derives buildProjectDependencyGraph fileHashes from the exact source bytes parsed by analyzeStructure', async () => {
    const { buildProjectDependencyGraph } = await import('./project-graph.js');
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'apps/web/src'), { recursive: true });
    const openapiPath = path.join(root, 'openapi.json');
    fs.writeFileSync(
      openapiPath,
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Test', version: '1.0.0' },
        paths: {
          '/api/items': {
            get: {
              operationId: 'getItems',
              responses: { '200': { description: 'ok' } },
            },
          },
        },
      }),
      'utf8',
    );
    const sourceBytes = Buffer.from('\uFEFFexport function loadItems() {\n  return fetch("/api/items");\n}\n', 'utf8');
    const sourcePath = path.join(root, 'apps/web/src/items.ts');
    fs.writeFileSync(sourcePath, sourceBytes);

    const snapshot = buildProjectDependencyGraph({
      projectRoot: root,
      config: {
        frontend: {
          root: 'apps/web',
          include: ['src/**/*.ts'],
          exclude: [],
        },
        backend: {
          openapi: 'openapi.json',
        },
      },
    });

    const expectedHash = createHash('sha256').update(sourceBytes).digest('hex');
    expect(snapshot.fileHashes).toEqual({
      'apps/web/src/items.ts': expectedHash,
    });

    const provider = createProjectSourceProvider({
      projectRoot: root,
      fileHashes: snapshot.fileHashes,
    });
    const read = provider.readFile('apps/web/src/items.ts');
    expect(read.status).toBe('ok');
    expect(read.lines?.[0]).toContain('export function loadItems()');
  });
});
