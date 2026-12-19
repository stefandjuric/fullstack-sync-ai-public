import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assessCapHandlerFreshness,
  capHandlersCurrentPath,
  importCapHandlers,
  importCsnArtifact,
  loadCapHandlerSnapshot,
  persistCapHandlerSnapshot,
  validateCapHandlerSnapshot,
  type CapHandlerBinding,
  type CapHandlerSnapshot,
  type CsnImportSnapshot,
} from './index.js';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function write(root: string, rel: string, text: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

const loc = (file: string, line = 1) => ({ $location: { file, line, col: 9 } });

function catalogCsn(extra: Record<string, unknown> = {}, serviceExtra: Record<string, unknown> = {}) {
  return {
    definitions: {
      'my.Books': { kind: 'entity', elements: { ID: { key: true, type: 'cds.Integer' } } },
      CatalogService: { kind: 'service', ...loc('srv/cat-service.cds'), ...serviceExtra },
      'CatalogService.Books': {
        kind: 'entity',
        projection: { from: { ref: ['my.Books'] } },
        elements: { ID: { key: true, type: 'cds.Integer' } },
        actions: {
          promote: { kind: 'action' },
          preview: { kind: 'function', returns: { type: 'cds.String' } },
          archive: { kind: 'action' },
        },
      },
      'CatalogService.Authors': {
        kind: 'entity',
        projection: { from: { ref: ['my.Books'] } },
        elements: { ID: { key: true, type: 'cds.Integer' } },
        actions: { archive: { kind: 'action' } },
      },
      'CatalogService.submitOrder': { kind: 'action' },
      'CatalogService.OrderPlaced': { kind: 'event', elements: { ID: { type: 'cds.Integer' } } },
      ...extra,
    },
  };
}

function setup(
  files: Record<string, string>,
  csn: object = catalogCsn(),
  cdsText = 'service CatalogService {}\n',
): { root: string; csn: CsnImportSnapshot } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-cap-bind-'));
  roots.push(root);
  write(root, 'srv/cat-service.cds', cdsText);
  write(root, 'gen/model.csn.json', JSON.stringify(csn));
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  const snapshot = importCsnArtifact({
    projectRoot: root,
    projectId: 'cap-bind',
    artifactPath: 'gen/model.csn.json',
    sourceSnapshotId: 'snap',
    nowIso: '2026-12-19T00:00:00.000Z',
  });
  return { root, csn: snapshot };
}

function run(root: string, csn: CsnImportSnapshot | null): CapHandlerSnapshot {
  return importCapHandlers({
    projectRoot: root,
    projectId: 'cap-bind',
    sourceSnapshotId: 'snap',
    csn,
    odata: null,
    nowIso: '2026-12-19T00:00:00.000Z',
  });
}

function bindings(snap: CapHandlerSnapshot): CapHandlerBinding[] {
  return snap.registrations.flatMap((r) => r.bindings);
}

const classImpl = (body: string, exportLine = 'module.exports = CatalogService') => `const cds = require('@sap/cds')
class CatalogService extends cds.ApplicationService {
  init() {
${body}
    return super.init()
  }
}
${exportLine}
`;

describe('CAP handler service binding', () => {
  it('binds the sibling implementation file to the service declared beside it', () => {
    const { root, csn } = setup({ 'srv/cat-service.js': classImpl(`    this.on('submitOrder', () => {})`) });
    const snap = run(root, csn);
    expect(snap.services).toEqual([
      expect.objectContaining({
        service: 'CatalogService',
        cdsFile: 'srv/cat-service.cds',
        resolution: 'exact',
        authority: 'sibling-convention',
        implFile: 'srv/cat-service.js',
        reason: 'default-export',
      }),
    ]);
    expect(bindings(snap)[0]).toMatchObject({
      service: 'CatalogService',
      eventKind: 'unbound-action',
      operation: 'CatalogService.submitOrder',
      resolution: 'exact',
    });
  });

  it('finds sibling files in lib/ and handlers/ subdirectories', () => {
    const { root, csn } = setup({ 'srv/handlers/cat-service.ts': classImpl(`    this.on('submitOrder', () => {})`, 'export default CatalogService') });
    expect(run(root, csn).services[0]).toMatchObject({ implFile: 'srv/handlers/cat-service.ts', resolution: 'exact' });
  });

  it('gives @impl precedence over the sibling and marks the sibling superseded', () => {
    const { root, csn } = setup(
      {
        'srv/cat-service.js': classImpl(`    this.on('submitOrder', () => {})`),
        'srv/impl/custom.js': classImpl(`    this.before('CREATE', 'Books', () => {})`),
      },
      catalogCsn({}, { '@impl': 'srv/impl/custom.js' }),
    );
    const snap = run(root, csn);
    expect(snap.services[0]).toMatchObject({
      authority: 'impl-annotation',
      implFile: 'srv/impl/custom.js',
      superseded: [{ file: 'srv/cat-service.js', authority: 'sibling-convention' }],
    });
    const sibling = snap.scopes.find((s) => s.file === 'srv/cat-service.js');
    expect(sibling).toMatchObject({ serviceResolution: 'unresolved', reason: 'superseded-by-impl-annotation' });
    const siblingBindings = snap.registrations.filter((r) => r.file === 'srv/cat-service.js').flatMap((r) => r.bindings);
    expect(siblingBindings.every((b) => b.resolution !== 'exact' && b.service === undefined)).toBe(true);
  });

  it('resolves ./ @impl paths against the .cds directory and other paths against the project root', () => {
    const files = {
      'srv/custom.js': classImpl(`    this.on('submitOrder', () => {})`),
      'custom.js': classImpl(`    this.on('submitOrder', () => {})`),
    };
    const dotSlash = setup(files, catalogCsn({}, { '@impl': './custom.js' }));
    expect(run(dotSlash.root, dotSlash.csn).services[0]).toMatchObject({
      resolution: 'exact',
      authority: 'impl-annotation',
      implFile: 'srv/custom.js',
    });
    const rootRelative = setup(files, catalogCsn({}, { '@impl': 'custom.js' }));
    expect(run(rootRelative.root, rootRelative.csn).services[0]).toMatchObject({ implFile: 'custom.js' });
  });

  it('never resolves ../ @impl paths relative to the .cds file', () => {
    const { root, csn } = setup(
      { 'custom.js': classImpl(`    this.on('submitOrder', () => {})`) },
      catalogCsn({}, { '@impl': '../custom.js' }),
    );
    const snap = run(root, csn);
    expect(snap.services[0]).toMatchObject({ resolution: 'unresolved', reason: 'impl-annotation-target-not-found' });
    expect(bindings(snap).some((b) => b.resolution === 'exact')).toBe(false);
  });

  it('reports an @impl path that does not exist instead of falling back to the sibling', () => {
    const { root, csn } = setup(
      { 'srv/cat-service.js': classImpl(`    this.on('submitOrder', () => {})`) },
      catalogCsn({}, { '@impl': 'srv/missing.js' }),
    );
    const snap = run(root, csn);
    expect(snap.services[0]).toMatchObject({ resolution: 'unresolved', reason: 'impl-annotation-target-not-found' });
    expect(bindings(snap).some((b) => b.resolution === 'exact')).toBe(false);
  });

  it('uses cds.requires.<service>.impl from package.json when no annotation or sibling exists', () => {
    const { root, csn } = setup({
      'package.json': JSON.stringify({ cds: { requires: { CatalogService: { impl: 'app/logic.js' } } } }),
      'app/logic.js': classImpl(`    this.on('submitOrder', () => {})`),
    });
    expect(run(root, csn).services[0]).toMatchObject({ authority: 'config-impl', implFile: 'app/logic.js', resolution: 'exact' });
  });

  it('never claims a service from a class name or file name alone', () => {
    const csnJson = catalogCsn();
    delete (csnJson.definitions.CatalogService as Record<string, unknown>).$location;
    const { root, csn } = setup(
      { 'srv/cat-service.js': classImpl(`    this.on('submitOrder', () => {})`) },
      csnJson,
      'namespace my;\n',
    );
    const snap = run(root, csn);
    expect(snap.services[0]).toMatchObject({ resolution: 'unresolved', reason: 'service-source-location-unknown' });
    expect(snap.scopes[0]).toMatchObject({
      serviceResolution: 'unresolved',
      serviceCandidates: ['CatalogService'],
      reason: 'name-or-file-name-hint-only',
    });
    expect(bindings(snap).every((b) => b.resolution === 'unresolved')).toBe(true);
  });

  it('selects impl[name] from an object export and leaves other keys unbound', () => {
    const { root, csn } = setup({
      'srv/cat-service.js': `const cds = require('@sap/cds')
class A extends cds.ApplicationService { init() { this.on('submitOrder', () => {}); return super.init() } }
class B extends cds.ApplicationService { init() { this.on('submitOrder', () => {}); return super.init() } }
module.exports = { CatalogService: A, OtherService: B }
`,
    });
    const snap = run(root, csn);
    expect(snap.services[0]).toMatchObject({ resolution: 'exact', exportKey: 'CatalogService' });
    const exact = bindings(snap).filter((b) => b.resolution === 'exact');
    expect(exact).toHaveLength(1);
  });

  it('does not select an export keyed by the short name of a namespaced service', () => {
    const csnJson = catalogCsn();
    const defs = csnJson.definitions as Record<string, unknown>;
    for (const key of Object.keys(defs).filter((k) => k.startsWith('CatalogService'))) {
      defs[`my.${key}`] = defs[key];
      delete defs[key];
    }
    const { root, csn } = setup(
      {
        'srv/cat-service.js': `const cds = require('@sap/cds')
class A extends cds.ApplicationService { init() { this.on('submitOrder', () => {}); return super.init() } }
module.exports = { CatalogService: A }
`,
      },
      csnJson,
      'namespace my;\nservice CatalogService {}\n',
    );
    const snap = run(root, csn);
    expect(snap.services[0]).toMatchObject({
      service: 'my.CatalogService',
      resolution: 'unresolved',
      reason: 'export-key-is-short-name-of-namespaced-service',
    });
    expect(bindings(snap).some((b) => b.resolution === 'exact')).toBe(false);
  });

  it('observes registrations without claims when no CSN is available', () => {
    const { root } = setup({ 'srv/cat-service.js': classImpl(`    this.on('submitOrder', () => {})`) });
    const snap = run(root, null);
    expect(snap.completeness).toBe('partial');
    expect(snap.diagnostics.map((d) => d.code)).toContain('cap-handlers-csn-unavailable');
    expect(bindings(snap).every((b) => b.resolution === 'unresolved')).toBe(true);
  });
});

describe('CAP handler event and target correlation', () => {
  it('normalizes upstream aliases and expands SAVE, prefixing relative targets with the service', () => {
    const { root, csn } = setup({
      'srv/cat-service.js': classImpl(`    this.before('GET', 'Books', () => {})
    this.before('SAVE', 'Books', () => {})
    this.after('each', 'Books', () => {})
    this.before('POST', 'CatalogService.Books', () => {})`),
    });
    const snap = run(root, csn);
    const byReg = snap.registrations.map((r) => r.bindings.map((b) => [b.event, b.target, b.resolution]));
    expect(byReg).toEqual([
      [['READ', 'CatalogService.Books', 'exact']],
      [
        ['CREATE', 'CatalogService.Books', 'exact'],
        ['UPSERT', 'CatalogService.Books', 'exact'],
        ['UPDATE', 'CatalogService.Books', 'exact'],
      ],
      [['READ', 'CatalogService.Books', 'exact']],
      [['CREATE', 'CatalogService.Books', 'exact']],
    ]);
    expect(snap.registrations[0]?.bindings[0]?.related?.projectionSource).toBe('my.Books');
  });

  it('classifies bound operations with and without targets', () => {
    const { root, csn } = setup({
      'srv/cat-service.js': classImpl(`    this.on('promote', 'Books', () => {})
    this.on('preview', () => {})
    this.on('archive', () => {})
    this.on('promote', 'Authors', () => {})`),
    });
    const all = bindings(run(root, csn));
    expect(all.map((b) => [b.eventKind, b.resolution, b.operation ?? b.operationCandidates])).toEqual([
      ['bound-action', 'exact', 'CatalogService.Books.promote'],
      ['bound-function', 'inferred', 'CatalogService.Books.preview'],
      ['unknown', 'ambiguous', ['CatalogService.Authors.archive', 'CatalogService.Books.archive']],
      ['unknown', 'unresolved', undefined],
    ]);
    expect(all[3]?.reason).toBe('operation-not-bound-to-target');
  });

  it('classifies wildcard, declared events, error handlers and service-wide CRUD', () => {
    const { root, csn } = setup({
      'srv/cat-service.js': classImpl(`    this.before('*', () => {})
    this.on('OrderPlaced', () => {})
    this.on('error', () => {})
    this.before('READ', () => {})`),
    });
    expect(bindings(run(root, csn)).map((b) => [b.eventKind, b.resolution, b.reason])).toEqual([
      ['wildcard', 'wildcard', 'all-events-of-service'],
      ['declared-event', 'exact', 'declared-event-of-service'],
      ['error', 'exact', 'service-error-handler'],
      ['crud', 'wildcard', 'all-entities-of-service'],
    ]);
  });

  it('refuses qualified-looking, missing, dynamic and undeclared selectors', () => {
    const { root, csn } = setup({
      'srv/cat-service.js': classImpl(`    this.before('READ', 'my.Books', () => {})
    this.before('READ', 'Nope', () => {})
    this.before('READ', pick(), () => {})
    this.on('notDeclared', () => {})`),
    });
    expect(bindings(run(root, csn)).map((b) => [b.resolution, b.reason])).toEqual([
      ['unresolved', 'target-not-in-model'],
      ['unresolved', 'target-not-in-model'],
      ['unresolved', 'dynamic-target-expression'],
      ['unresolved', 'event-not-declared-in-service'],
    ]);
  });

  it('qualifies cds.entities(namespace) members with the namespace, not the service', () => {
    const { root, csn } = setup({
      'srv/cat-service.js': classImpl(`    const { Books } = cds.entities('my')
    this.before('READ', Books, () => {})`),
    });
    const [b] = bindings(run(root, csn));
    expect(b).toMatchObject({ target: 'my.Books', resolution: 'unresolved', reason: 'target-not-exposed-by-service' });
  });
});

describe('CAP handler snapshot persistence and freshness', () => {
  it('persists, validates, and reloads a snapshot without runtime claims', () => {
    const { root, csn } = setup({ 'srv/cat-service.js': classImpl(`    this.on('submitOrder', () => {})`) });
    const snap = run(root, csn);
    expect(validateCapHandlerSnapshot(snap)).toEqual(snap);
    persistCapHandlerSnapshot(root, snap);
    expect(fs.existsSync(capHandlersCurrentPath(root))).toBe(true);
    const loaded = loadCapHandlerSnapshot(root, { expectedProjectId: 'cap-bind' });
    expect(loaded.availability).toBe('AVAILABLE_CURRENT');
    expect(loaded.snapshot).toEqual(snap);
    expect(loaded.snapshot?.runtimeProven).toBe(false);
    expect(loadCapHandlerSnapshot(root, { expectedProjectId: 'other' }).availability).toBe('INCOMPATIBLE');
    fs.writeFileSync(capHandlersCurrentPath(root), '{');
    expect(loadCapHandlerSnapshot(root).availability).toBe('CORRUPT');
  });

  it('keeps the previous valid snapshot when a later write is rejected or interrupted', () => {
    const { root, csn } = setup({ 'srv/cat-service.js': classImpl(`    this.on('submitOrder', () => {})`) });
    const snap = run(root, csn);
    persistCapHandlerSnapshot(root, snap);
    const current = capHandlersCurrentPath(root);
    const before = fs.readFileSync(current, 'utf8');

    const forged = { ...snap, runtimeProven: true } as unknown as CapHandlerSnapshot;
    expect(() => persistCapHandlerSnapshot(root, forged)).toThrow();
    expect(fs.readFileSync(current, 'utf8')).toBe(before);

    fs.writeFileSync(path.join(path.dirname(current), '.fssync-cap-handlers-1-1-dead.tmp'), '{"partial":');
    expect(loadCapHandlerSnapshot(root, { expectedProjectId: 'cap-bind' }).availability).toBe('AVAILABLE_CURRENT');

    if (process.getuid?.() !== 0) {
      fs.chmodSync(path.dirname(current), 0o500);
      try {
        expect(() => persistCapHandlerSnapshot(root, run(root, csn))).toThrow();
      } finally {
        fs.chmodSync(path.dirname(current), 0o700);
      }
      expect(fs.readFileSync(current, 'utf8')).toBe(before);
      expect(fs.readdirSync(path.dirname(current)).filter((f) => f.endsWith('.tmp'))).toEqual([
        '.fssync-cap-handlers-1-1-dead.tmp',
      ]);
    }
  });

  it('is deterministic for identical inputs', () => {
    const { root, csn } = setup({ 'srv/cat-service.js': classImpl(`    this.on('submitOrder', () => {})`) });
    expect(JSON.stringify(run(root, csn))).toBe(JSON.stringify(run(root, csn)));
  });

  it('reports changed callback files, CSN changes and config changes as stale', () => {
    const { root, csn } = setup({
      'srv/cat-service.js': `const cds = require('@sap/cds')
const { check } = require('./lib/check')
module.exports = class CatalogService extends cds.ApplicationService {
  init() { this.on('submitOrder', check); return super.init() }
}
`,
      'srv/lib/check.js': 'exports.check = (req) => req.data.ID\n',
    });
    const snap = run(root, csn);
    expect(assessCapHandlerFreshness(root, snap, { csn }).freshness).toBe('current');

    write(root, 'srv/lib/check.js', 'exports.check = (req) => req.data.title\n');
    const changed = assessCapHandlerFreshness(root, snap, { csn });
    expect(changed.freshness).toBe('stale');
    expect(changed.staleRegistrationIds).toEqual([snap.registrations[0]?.id]);

    const otherCsn = { ...csn, modelIdentity: { ...csn.modelIdentity, contentHash: 'different' } };
    expect(assessCapHandlerFreshness(root, snap, { csn: otherCsn }).csn).toBe('stale');

    write(root, 'package.json', JSON.stringify({ cds: { requires: { CatalogService: { impl: 'x.js' } } } }));
    expect(assessCapHandlerFreshness(root, snap, { csn }).config).toBe('stale');
  });

  it('redacts credential-like text from persisted selectors', () => {
    const secret = `ghp_${'A'.repeat(36)}`;
    const { root, csn } = setup({
      'srv/cat-service.js': classImpl(`    this.on(lookup('${secret}'), () => {})`),
    });
    const snap = run(root, csn);
    const text = JSON.stringify(snap);
    expect(text).not.toContain(secret);
  });
});
