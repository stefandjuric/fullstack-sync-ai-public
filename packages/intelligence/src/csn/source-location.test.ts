import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  importCsnArtifact,
  validateCsnImportSnapshot,
  verifyDeclarationLocation,
  type CsnImportSnapshot,
  type ResolvedSourceLocation,
} from '../index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, '../../fixtures/csn');
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function writeProject(files: Readonly<Record<string, string>>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-loc-'));
  tempDirs.push(root);
  for (const [relative, body] of Object.entries(files)) {
    const absolute = path.join(root, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, body);
  }
  return root;
}

function importDefinitions(
  root: string,
  definitions: Record<string, unknown>,
  overrides: { readonly maxBytes?: number } = {},
): CsnImportSnapshot {
  const artifact = 'model/case.csn.json';
  const absolute = path.join(root, artifact);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, JSON.stringify({ definitions }));
  return importCsnArtifact({
    projectRoot: root,
    projectId: 'loc-project',
    artifactPath: artifact,
    sourceSnapshotId: 'snap-loc',
    nowIso: '2026-12-11T00:00:00.000Z',
    ...overrides,
  });
}

function point(file: string, line: number, column: number): ResolvedSourceLocation {
  return {
    originalUri: file,
    resolvedPath: file,
    resolution: 'resolved',
    startLine: line,
    startColumn: column,
    span: {
      startLine: line,
      startColumn: column,
      endLine: line,
      endColumn: column,
    },
    spanCompleteness: 'start-only',
    locationOrigin: 'compiler-declared',
    locationFreshness: 'unknown',
    confidence: 'medium',
  };
}

describe('F15.3 CDS source location verification', () => {
  it('verifies the fixture CDS and keeps name-token ends distinct from the declaration body', () => {
    const source = fs.readFileSync(path.join(fixtureDir, 'located-schema.cds'), 'utf8');
    const lines = source.split('\n');
    expect(lines[0]?.indexOf('located')).toBe(15);
    expect(lines[2]?.indexOf('Books')).toBe(7);
    expect(lines[3]?.indexOf('ID')).toBe(6);
    expect(lines[4]?.indexOf('title')).toBe(2);

    const root = writeProject({});
    fs.mkdirSync(path.join(root, 'db'), { recursive: true });
    fs.mkdirSync(path.join(root, 'model'), { recursive: true });
    fs.copyFileSync(
      path.join(fixtureDir, 'located-schema.cds'),
      path.join(root, 'db/located-schema.cds'),
    );
    fs.copyFileSync(path.join(fixtureDir, 'located.csn.json'), path.join(root, 'model/located.csn.json'));

    const snap = importCsnArtifact({
      projectRoot: root,
      projectId: 'loc-project',
      artifactPath: 'model/located.csn.json',
      sourceSnapshotId: 'snap-loc',
      nowIso: '2026-12-11T00:00:00.000Z',
    });
    expect(() => validateCsnImportSnapshot(snap)).not.toThrow();

    const books = snap.definitions.find((d) => d.qualifiedName === 'demo.located.Books');
    expect(books?.location?.spanCompleteness).toBe('name-token');
    expect(books?.location?.locationOrigin).toBe('source-verified');
    expect(books?.location?.locationFreshness).toBe('current');
    expect(books?.location?.confidence).toBe('high');
    expect(books?.location?.startLine).toBe(3);
    expect(books?.location?.startColumn).toBe(8);
    expect(books?.location?.span?.endLine).toBe(3);
    expect(books?.location?.span?.endColumn).toBe(13);
    expect(books?.location?.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(books?.location?.spanCompleteness).not.toBe('declaration-verified');

    const id = books?.elements.find((element) => element.name === 'ID');
    expect(id?.location?.spanCompleteness).toBe('start-only');
    expect(id?.location?.span?.endLine).toBe(id?.location?.startLine);
    expect(id?.location?.span?.endColumn).toBe(id?.location?.startColumn);
    expect(id?.location?.locationOrigin).toBe('source-verified');

    const title = books?.elements.find((element) => element.name === 'title');
    expect(title?.location?.spanCompleteness).toBe('name-token');
    expect(title?.location?.span?.endColumn).toBe(8);
    expect(title?.location?.locationOrigin).toBe('source-verified');

    const namespace = snap.definitions.find((d) => d.qualifiedName === 'demo.located');
    expect(namespace?.location?.spanCompleteness).toBe('start-only');
    expect(namespace?.location?.locationOrigin).toBe('source-verified');
    expect(namespace?.location?.startColumn).toBe(16);

    const locatedEvidence = snap.evidence.filter((item) => item.id.startsWith('ev:csn-loc:'));
    expect(locatedEvidence.length).toBe(4);
    expect(locatedEvidence.every((item) => item.kind === 'file-span')).toBe(true);
    expect(locatedEvidence.every((item) => item.confidence === 'high')).toBe(true);
    expect(locatedEvidence.every((item) => item.freshness === 'current')).toBe(true);
    expect(locatedEvidence.every((item) => item.file === 'db/located-schema.cds')).toBe(true);
    expect(locatedEvidence.some((item) => item.span?.startLine === 3 && item.span.endColumn === 13)).toBe(
      true,
    );
  });

  it('counts CRLF files with the same 1-based lines as LF', () => {
    const source = fs
      .readFileSync(path.join(fixtureDir, 'located-schema.cds'), 'utf8')
      .replace(/\n/g, '\r\n');
    const root = writeProject({ 'db/located-schema.cds': source });
    const snap = importDefinitions(root, {
      'demo.located.Books': {
        kind: 'entity',
        $location: { file: 'db/located-schema.cds', line: 3, col: 8, endLine: 3, endCol: 13 },
      },
    });
    const books = snap.definitions.find((d) => d.qualifiedName === 'demo.located.Books');
    expect(books?.location?.locationOrigin).toBe('source-verified');
    expect(books?.location?.locationFreshness).toBe('current');
    expect(books?.location?.startLine).toBe(3);
  });

  it('does not treat a partial or inverted end as a name token', () => {
    const root = writeProject({
      'db/located-schema.cds': fs.readFileSync(path.join(fixtureDir, 'located-schema.cds')),
    });
    const snap = importDefinitions(root, {
      'demo.located.Partial': {
        kind: 'entity',
        $location: { file: 'db/located-schema.cds', line: 3, col: 8, endLine: 6 },
      },
      'demo.located.Inverted': {
        kind: 'entity',
        $location: { file: 'db/located-schema.cds', line: 3, col: 8, endLine: 1, endCol: 1 },
      },
      'demo.located.Books': {
        kind: 'entity',
        $location: { file: 'db/located-schema.cds', line: 3 },
      },
    });
    const partial = snap.definitions.find((d) => d.qualifiedName === 'demo.located.Partial');
    expect(partial?.location?.spanCompleteness).toBe('start-only');
    expect(partial?.location?.span?.endLine).toBe(3);
    expect(partial?.location?.span?.endColumn).toBe(8);
    const inverted = snap.definitions.find((d) => d.qualifiedName === 'demo.located.Inverted');
    expect(inverted?.location?.spanCompleteness).toBe('start-only');
    expect(inverted?.location?.span?.endLine).toBe(3);
    const implied = snap.definitions.find((d) => d.qualifiedName === 'demo.located.Books');
    expect(implied?.location?.startLine).toBe(3);
    expect(implied?.location?.startColumn).toBe(1);
    expect(implied?.location?.spanCompleteness).toBe('start-only');
    expect(implied?.location?.locationOrigin).toBe('source-verified');
  });

  it('verifies service and action names near their start lines', () => {
    const source = [
      'service CatalogService {',
      '  action submitOrder(book: Integer) returns Integer;',
      '}',
      '',
    ].join('\n');
    const serviceColumn = source.split('\n')[0]!.indexOf('CatalogService') + 1;
    const actionColumn = source.split('\n')[1]!.indexOf('submitOrder') + 1;
    const root = writeProject({ 'srv/cat-service.cds': source });
    const snap = importDefinitions(root, {
      'demo.nav.CatalogService': {
        kind: 'service',
        $location: { file: 'srv/cat-service.cds', line: 1, col: serviceColumn },
        actions: {
          submitOrder: {
            $location: {
              file: 'srv/cat-service.cds',
              line: 2,
              col: actionColumn,
              endLine: 2,
              endCol: actionColumn + 'submitOrder'.length,
            },
          },
        },
      },
    });
    const service = snap.definitions.find((d) => d.qualifiedName === 'demo.nav.CatalogService');
    expect(service?.location?.locationOrigin).toBe('source-verified');
    expect(service?.location?.spanCompleteness).toBe('start-only');
    const action = service?.operations.find((operation) => operation.name === 'submitOrder');
    expect(action?.location?.locationOrigin).toBe('source-verified');
    expect(action?.location?.spanCompleteness).toBe('name-token');
    expect(action?.location?.span?.endColumn).toBe(actionColumn + 'submitOrder'.length);
  });

  it('marks a missing CDS file missing-source and a content mismatch stale', () => {
    const root = writeProject({
      'db/schema.cds': 'namespace demo.nav;\n\nentity Authors {\n  key ID : UUID;\n}\n',
    });
    const snap = importDefinitions(root, {
      'demo.nav.Missing': {
        kind: 'entity',
        $location: { file: 'db/missing.cds', line: 1, col: 1 },
      },
      'demo.nav.Books': {
        kind: 'entity',
        $location: { file: 'db/schema.cds', line: 3, col: 8 },
      },
    });
    const missing = snap.definitions.find((d) => d.qualifiedName === 'demo.nav.Missing');
    expect(missing?.location?.locationFreshness).toBe('missing-source');
    expect(missing?.location?.locationOrigin).toBe('compiler-declared');
    expect(missing?.location?.confidence).toBe('low');
    expect(missing?.location?.sourceFingerprint).toBeUndefined();
    expect(snap.diagnostics.some((d) => d.code === 'source-location-missing-file')).toBe(true);

    const books = snap.definitions.find((d) => d.qualifiedName === 'demo.nav.Books');
    expect(books?.location?.locationFreshness).toBe('stale');
    expect(books?.location?.locationOrigin).toBe('compiler-declared');
    expect(books?.location?.confidence).toBe('low');
    expect(books?.location?.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(snap.evidence.some((item) => item.symbolName === 'Books')).toBe(false);
  });

  it('rejects an identifier outside the small window and a prefix of a longer name', () => {
    const distant = [
      'namespace demo.nav;',
      '',
      'entity Other {',
      '  key ID : UUID;',
      '}',
      '',
      '',
      '',
      '',
      'entity Books {',
      '  key ID : UUID;',
      '}',
      '',
    ].join('\n');
    const root = writeProject({
      'db/distant.cds': distant,
      'db/prefix.cds': 'entity Bookshop {\n  key ID : UUID;\n}\n',
    });
    const snap = importDefinitions(root, {
      'demo.nav.Books': {
        kind: 'entity',
        $location: { file: 'db/distant.cds', line: 3, col: 8 },
      },
      'demo.nav.Book': {
        kind: 'entity',
        $location: { file: 'db/prefix.cds', line: 1, col: 8 },
      },
    });
    expect(
      snap.definitions.find((d) => d.qualifiedName === 'demo.nav.Books')?.location?.locationFreshness,
    ).toBe('stale');
    expect(
      snap.definitions.find((d) => d.qualifiedName === 'demo.nav.Book')?.location?.locationOrigin,
    ).toBe('compiler-declared');
    expect(
      snap.definitions.find((d) => d.qualifiedName === 'demo.nav.Book')?.location?.locationFreshness,
    ).toBe('stale');
  });

  it('rejects escaped paths, symlink escapes, oversized files, and non-CDS paths', () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-loc-parent-'));
    tempDirs.push(parent);
    const root = path.join(parent, 'proj');
    fs.mkdirSync(path.join(root, 'db'), { recursive: true });
    const outside = path.join(parent, 'outside.cds');
    fs.writeFileSync(outside, 'entity Books {\n  key ID : UUID;\n}\n');
    fs.symlinkSync(outside, path.join(root, 'db/link.cds'));
    fs.writeFileSync(
      path.join(root, 'db/big.cds'),
      `entity Books {\n${'x'.repeat(64)}\n}\n`,
    );
    fs.writeFileSync(path.join(root, 'db/schema.cds'), 'entity Books {\n}\n');

    const snap = importDefinitions(root, {
      'demo.nav.Escaped': {
        kind: 'entity',
        $location: { file: '../outside.cds', line: 1, col: 8 },
      },
      'demo.nav.Linked': {
        kind: 'entity',
        $location: { file: 'db/link.cds', line: 1, col: 8 },
      },
      'demo.nav.Json': {
        kind: 'entity',
        $location: { file: 'model/case.csn.json', line: 1, col: 1 },
      },
    });
    for (const name of ['demo.nav.Escaped', 'demo.nav.Linked', 'demo.nav.Json']) {
      const location = snap.definitions.find((d) => d.qualifiedName === name)?.location;
      expect(location?.locationOrigin).not.toBe('source-verified');
    }
    expect(
      snap.definitions.find((d) => d.qualifiedName === 'demo.nav.Escaped')?.location?.resolution,
    ).toBe('rejected');
    expect(
      snap.definitions.find((d) => d.qualifiedName === 'demo.nav.Linked')?.location?.resolution,
    ).toBe('rejected');
    expect(snap.diagnostics.some((d) => d.code === 'source-location-not-cds')).toBe(true);

    const oversized = verifyDeclarationLocation({
      projectRoot: root,
      location: point('db/big.cds', 1, 8),
      localName: 'Books',
      sourceSnapshotId: 'snap-loc',
      ownerId: 'csn:demo.nav.Books',
      maxBytes: 16,
    });
    expect(oversized.location.resolution).toBe('rejected');
    expect(oversized.location.rejectionReason).toBe('source-oversized');
    expect(oversized.location.locationOrigin).toBe('unresolved');
    expect(oversized.location.sourceFingerprint).toBeUndefined();
    expect(oversized.evidence).toBeUndefined();
    expect(oversized.diagnostic?.code).toBe('source-location-oversized');
  });

  it('leaves a file with no start line unverified', () => {
    const root = writeProject({
      'db/schema.cds': 'entity Books {\n  key ID : UUID;\n}\n',
    });
    const snap = importDefinitions(root, {
      'demo.nav.Books': {
        kind: 'entity',
        $location: { file: 'db/schema.cds' },
      },
    });
    const books = snap.definitions.find((d) => d.qualifiedName === 'demo.nav.Books');
    expect(books?.location?.startLine).toBeUndefined();
    expect(books?.location?.span).toBeUndefined();
    expect(books?.location?.locationFreshness).toBe('unknown');
    expect(books?.location?.locationOrigin).toBe('compiler-declared');
    expect(books?.location?.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(snap.evidence.some((item) => item.id.startsWith('ev:csn-loc:'))).toBe(false);
  });

  it('invalidates a current claim when the recorded fingerprint no longer matches', () => {
    const root = writeProject({
      'db/schema.cds': 'entity Books {\n  key ID : UUID;\n}\n',
    });
    const snap = importDefinitions(root, {
      'demo.nav.Books': {
        kind: 'entity',
        $location: { file: 'db/schema.cds', line: 1, col: 8, endLine: 1, endCol: 13 },
      },
    });
    const books = snap.definitions.find((d) => d.qualifiedName === 'demo.nav.Books');
    expect(books?.location?.locationOrigin).toBe('source-verified');
    const again = verifyDeclarationLocation({
      projectRoot: root,
      location: books!.location!,
      localName: 'Books',
      sourceSnapshotId: 'snap-loc',
      ownerId: books!.id,
      expectedFingerprint: 'a'.repeat(64),
    });
    expect(again.location.locationFreshness).toBe('stale');
    expect(again.location.locationOrigin).toBe('compiler-declared');
    expect(again.location.confidence).toBe('low');
    expect(again.location.sourceFingerprint).toBe(books?.location?.sourceFingerprint);
    expect(again.evidence).toBeUndefined();
    expect(again.diagnostic?.code).toBe('source-location-stale');
  });
});
