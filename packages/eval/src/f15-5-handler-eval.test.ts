/**
 * F15.5 independent CAP handler binding evaluation against the frozen corpus in
 * `packages/eval/fixtures/f15-5/handler-assertions.json`.
 *
 * Synthetic JS/TS samples always run (compiler-produced CSN/EDMX fixtures are committed).
 * Authentic Bookshop / procurement assertions require the provisioned corpus under
 * `.local/f14-8-eval` (or F15_5_EVAL_CORPUS); they are skipped, never silently passed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  assessCapHandlerFreshness,
  importCapHandlers,
  importCsnArtifact,
  importODataArtifact,
  type CapHandlerBinding,
  type CapHandlerRegistration,
  type CapHandlerSnapshot,
  type CsnImportSnapshot,
  type ODataImportSnapshot,
} from '@fssync/intelligence';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fixturesRoot = path.join(repoRoot, 'packages/eval/fixtures/f15-5');
const evalRoot = process.env.F15_5_EVAL_CORPUS ?? path.join(repoRoot, '.local/f14-8-eval');
const resultsDir = path.join(repoRoot, '.local/f15-5-eval');
const NOW = '2026-12-19T00:00:00.000Z';

interface CallbackExpect {
  readonly form?: string;
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
}

interface Expect {
  readonly [key: string]: unknown;
  readonly phase?: string;
  readonly service?: string;
  readonly event?: string;
  readonly eventKind?: string;
  readonly target?: string | null;
  readonly operation?: string;
  readonly resolution?: string;
  readonly receiverKind?: string;
  readonly callback?: CallbackExpect;
  readonly reqDataFieldsInclude?: readonly string[];
  readonly reqMembersInclude?: readonly string[];
  readonly requestParameter?: string;
  readonly conditional?: boolean;
  readonly inLoop?: boolean;
  readonly forbidTargets?: readonly string[];
  readonly forbidOperations?: readonly string[];
}

interface Assertion {
  readonly id: string;
  readonly category: string;
  readonly corpus: 'orders-js' | 'catalog-ts' | 'bookshop-authentic' | 'procurement-authentic';
  readonly kind: string;
  readonly adversarial: boolean;
  readonly supported: boolean;
  readonly requiresProvisioned?: boolean;
  readonly at?: { readonly file: string; readonly line: number; readonly column: number };
  readonly expect?: Expect;
}

interface AssertionFile {
  readonly targets: {
    readonly supportedBindingRecall: number;
    readonly exactBindingPrecision: number;
    readonly adversarialFalseExact: number;
    readonly falseCapDetections: number;
    readonly staleMarkedCurrent: number;
    readonly contextInvalidReferences: number;
  };
  readonly assertions: readonly Assertion[];
}

interface Outcome {
  readonly id: string;
  readonly corpus: string;
  readonly kind: string;
  readonly category: string;
  readonly adversarial: boolean;
  readonly pass: boolean;
  readonly skipped: boolean;
  readonly detail: string;
  readonly falseExact: boolean;
  readonly falseDetection: boolean;
  readonly positiveBinding: boolean;
}

const file = JSON.parse(
  fs.readFileSync(path.join(fixturesRoot, 'handler-assertions.json'), 'utf8'),
) as AssertionFile;
const outcomes: Outcome[] = [];
const tempDirs: string[] = [];
const CLAIMS = new Set(['exact', 'inferred', 'wildcard']);

afterAll(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function stage(source: string, label: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `f15-5-${label}-`));
  tempDirs.push(root);
  fs.cpSync(source, root, {
    recursive: true,
    filter: (src) => !src.split(path.sep).includes('node_modules'),
  });
  return root;
}

function importModels(
  root: string,
  csnRel: string,
  edmxRels: readonly string[],
  id: string,
): { csn: CsnImportSnapshot; odata: ODataImportSnapshot | null } {
  const csn = importCsnArtifact({
    projectRoot: root,
    projectId: id,
    artifactPath: csnRel,
    sourceSnapshotId: `${id}-snap`,
    nowIso: NOW,
  });
  const snaps = edmxRels.map((rel) =>
    importODataArtifact({ projectRoot: root, projectId: id, artifactPath: rel, sourceSnapshotId: `${id}-snap`, nowIso: NOW }),
  );
  const odata: ODataImportSnapshot | null =
    snaps.length === 0 ? null : { ...snaps[0]!, definitions: snaps.flatMap((s) => s.definitions) };
  return { csn, odata };
}

function edmxFiles(root: string, dir: string): string[] {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  return fs
    .readdirSync(abs)
    .filter((f) => f.endsWith('.edmx.xml'))
    .sort()
    .map((f) => `${dir}/${f}`);
}

function handlers(root: string, id: string, csn: CsnImportSnapshot | null, odata: ODataImportSnapshot | null): CapHandlerSnapshot {
  return importCapHandlers({ projectRoot: root, projectId: id, sourceSnapshotId: `${id}-snap`, csn, odata, nowIso: NOW });
}

function stageSample(sample: 'orders-js' | 'catalog-ts'): { root: string; snap: CapHandlerSnapshot; csn: CsnImportSnapshot } {
  const root = stage(path.join(fixturesRoot, 'samples', sample), sample);
  const models = importModels(root, 'model/model.csn.json', edmxFiles(root, 'model/odata'), `f15-5-${sample}`);
  return { root, snap: handlers(root, `f15-5-${sample}`, models.csn, models.odata), csn: models.csn };
}

const authenticPaths = {
  bookshop: {
    checkout: path.join(evalRoot, 'checkouts/bookshop'),
    generated: path.join(evalRoot, 'generated/bookshop/v10'),
  },
  procurement: {
    checkout: path.join(repoRoot, 'packages/eval/fixtures/f14-8/samples/procurement'),
    generated: path.join(evalRoot, 'generated/procurement/v10'),
  },
} as const;

function authenticAvailable(sample: keyof typeof authenticPaths): boolean {
  const p = authenticPaths[sample];
  return fs.existsSync(p.checkout) && fs.existsSync(path.join(p.generated, 'model.csn.json'));
}

function stageAuthentic(sample: keyof typeof authenticPaths): { root: string; snap: CapHandlerSnapshot } {
  const p = authenticPaths[sample];
  const root = stage(p.checkout, sample);
  const modelDir = path.join(root, '.fssync-eval-model');
  fs.mkdirSync(modelDir, { recursive: true });
  for (const f of fs.readdirSync(p.generated)) {
    if (f === 'model.csn.json' || f.endsWith('.edmx.xml')) fs.copyFileSync(path.join(p.generated, f), path.join(modelDir, f));
  }
  const models = importModels(root, '.fssync-eval-model/model.csn.json', edmxFiles(root, '.fssync-eval-model'), `f15-5-${sample}`);
  return { root, snap: handlers(root, `f15-5-${sample}`, models.csn, models.odata) };
}

function registrationAt(snap: CapHandlerSnapshot, at: NonNullable<Assertion['at']>): CapHandlerRegistration[] {
  return snap.registrations.filter(
    (r) => r.file === at.file && r.span.startLine === at.line && r.span.startColumn === at.column,
  );
}

function bindingMismatch(reg: CapHandlerRegistration, b: CapHandlerBinding, e: Expect): string | undefined {
  if (e.phase !== undefined && b.phase !== e.phase) return `phase ${b.phase}`;
  if (e.eventKind !== undefined && b.eventKind !== e.eventKind) return `eventKind ${b.eventKind}`;
  if ('operation' in e && b.operation !== e.operation) return `operation ${b.operation ?? 'none'}`;
  if (e.resolution !== undefined && b.resolution !== e.resolution) return `resolution ${b.resolution} (${b.reason})`;
  if (e.receiverKind !== undefined && reg.receiverKind !== e.receiverKind) return `receiver ${reg.receiverKind}`;
  if (e.conditional !== undefined && reg.conditional !== e.conditional) return `conditional ${reg.conditional}`;
  if (e.inLoop !== undefined && reg.inLoop !== e.inLoop) return `inLoop ${reg.inLoop}`;
  if (e.requestParameter !== undefined && reg.callback.requestParameter !== e.requestParameter) {
    return `requestParameter ${reg.callback.requestParameter ?? 'none'}`;
  }
  for (const field of e.reqDataFieldsInclude ?? []) {
    if (!reg.callback.reqDataFields.includes(field)) return `req.data.${field} missing`;
  }
  for (const member of e.reqMembersInclude ?? []) {
    if (!reg.callback.reqMembers.includes(member)) return `req.${member} missing`;
  }
  const cb = e.callback;
  if (cb) {
    if (cb.form !== undefined && reg.callback.form !== cb.form) return `callback form ${reg.callback.form}`;
    if (cb.file !== undefined && reg.callback.file !== cb.file) return `callback file ${reg.callback.file ?? 'none'}`;
    if (cb.line !== undefined && reg.callback.span?.startLine !== cb.line) return `callback line ${reg.callback.span?.startLine}`;
    if (cb.column !== undefined && reg.callback.span?.startColumn !== cb.column) {
      return `callback column ${reg.callback.span?.startColumn}`;
    }
  }
  return undefined;
}

function evaluateBinding(snap: CapHandlerSnapshot, a: Assertion): { pass: boolean; detail: string; falseExact: boolean } {
  const regs = registrationAt(snap, a.at!);
  if (regs.length !== 1) return { pass: false, detail: `registrations at location: ${regs.length}`, falseExact: false };
  const reg = regs[0]!;
  const e = a.expect!;
  for (const t of e.forbidTargets ?? []) {
    if (reg.bindings.some((b) => b.target === t)) return { pass: false, detail: `forbidden target ${t}`, falseExact: true };
  }
  for (const op of e.forbidOperations ?? []) {
    if (reg.bindings.some((b) => b.operation === op)) return { pass: false, detail: `forbidden operation ${op}`, falseExact: true };
  }
  const candidates = reg.bindings.filter(
    (b) =>
      (e.service === undefined || b.service === e.service) &&
      (e.event === undefined || b.event === e.event) &&
      (!('target' in e) || b.target === e.target),
  );
  if (candidates.length === 0) {
    const seen = reg.bindings.map((b) => `${b.service ?? '?'}|${b.event ?? '?'}|${b.target ?? 'null'}|${b.resolution}`).join(', ');
    return { pass: false, detail: `no binding matches identity; have [${seen}]`, falseExact: false };
  }
  const mismatches = candidates.map((b) => bindingMismatch(reg, b, e));
  if (mismatches.some((m) => m === undefined)) return { pass: true, detail: 'ok', falseExact: false };
  const falseExact =
    a.adversarial && e.resolution !== 'exact' && candidates.some((b) => CLAIMS.has(b.resolution) && !CLAIMS.has(e.resolution ?? ''));
  return { pass: false, detail: mismatches.join('; '), falseExact };
}

function evaluate(snap: CapHandlerSnapshot, a: Assertion): { pass: boolean; detail: string; falseExact: boolean; falseDetection: boolean } {
  const e = a.expect ?? {};
  switch (a.kind) {
    case 'binding':
      return { ...evaluateBinding(snap, a), falseDetection: false };
    case 'no-registration': {
      const regs = registrationAt(snap, a.at!);
      const claim = regs.some((r) => r.bindings.some((b) => CLAIMS.has(b.resolution)));
      return { pass: regs.length === 0, detail: `registrations ${regs.length}`, falseExact: claim, falseDetection: regs.length > 0 };
    }
    case 'no-claim': {
      const regs = registrationAt(snap, a.at!);
      const claims = regs.flatMap((r) => r.bindings.filter((b) => CLAIMS.has(b.resolution)));
      return {
        pass: claims.length === 0,
        detail: claims.length === 0 ? `ok (${regs.length} unbound registration(s))` : `claims: ${claims.map((b) => b.resolution).join(',')}`,
        falseExact: claims.length > 0,
        falseDetection: false,
      };
    }
    case 'unresolved': {
      const regs = registrationAt(snap, a.at!);
      if (regs.length !== 1) return { pass: false, detail: `registrations ${regs.length}`, falseExact: false, falseDetection: false };
      const reg = regs[0]!;
      const scope = snap.scopes.find((s) => s.id === reg.scopeId);
      const forbidden = (e.forbidResolutions as string[] | undefined) ?? [];
      const bad = reg.bindings.filter((b) => forbidden.includes(b.resolution));
      const missing = ((e.serviceCandidatesInclude as string[] | undefined) ?? []).filter(
        (c) => !(scope?.serviceCandidates ?? []).includes(c),
      );
      const pass = bad.length === 0 && scope?.serviceResolution === e.serviceResolution && missing.length === 0;
      return {
        pass,
        detail: `scope ${scope?.serviceResolution} candidates [${(scope?.serviceCandidates ?? []).join(',')}] forbidden ${bad.length}`,
        falseExact: bad.length > 0,
        falseDetection: false,
      };
    }
    case 'lineage': {
      const regs = registrationAt(snap, a.at!);
      const hit = regs.flatMap((r) => r.bindings).find((b) => b.target === e.target);
      const pass = hit?.related?.projectionSource === e.projectionSource;
      return { pass, detail: `projectionSource ${hit?.related?.projectionSource ?? 'none'}`, falseExact: false, falseDetection: false };
    }
    case 'service-binding': {
      const svc = snap.services.find((s) => s.service === e.service);
      const scope = snap.scopes.find((s) => s.id === svc?.scopeId);
      const problems: string[] = [];
      if (!svc) problems.push('service missing');
      if (svc && svc.implFile !== e.file) problems.push(`implFile ${svc.implFile ?? 'none'}`);
      if (svc && svc.authority !== e.authority) problems.push(`authority ${svc.authority ?? 'none'}`);
      if (svc && svc.resolution !== e.resolution) problems.push(`resolution ${svc.resolution} (${svc.reason})`);
      if (e.exportKey !== undefined && svc?.exportKey !== e.exportKey) problems.push(`exportKey ${svc?.exportKey ?? 'none'}`);
      if (e.serviceImplWrapper !== undefined && scope?.serviceImplWrapper !== e.serviceImplWrapper) {
        problems.push(`serviceImplWrapper ${scope?.serviceImplWrapper}`);
      }
      return { pass: problems.length === 0, detail: problems.join('; ') || 'ok', falseExact: false, falseDetection: false };
    }
    case 'duplicate-count': {
      const count = snap.registrations.filter((r) =>
        r.bindings.some(
          (b) => b.service === e.service && b.phase === e.phase && b.event === e.event && b.target === e.target,
        ),
      ).length;
      return { pass: count === e.count, detail: `count ${count}`, falseExact: false, falseDetection: false };
    }
    case 'no-registrations-under': {
      const regs = snap.registrations.filter((r) => r.file.startsWith(e.prefix as string));
      return { pass: regs.length === 0, detail: `registrations ${regs.length}`, falseExact: false, falseDetection: regs.length > 0 };
    }
    case 'no-handlers': {
      const claims = snap.registrations.flatMap((r) => r.bindings.filter((b) => CLAIMS.has(b.resolution)));
      const pass = snap.registrations.length === e.registrations && claims.length === e.claims;
      return { pass, detail: `registrations ${snap.registrations.length} claims ${claims.length}`, falseExact: claims.length > 0, falseDetection: snap.registrations.length > 0 };
    }
    default:
      return { pass: false, detail: `unknown kind ${a.kind}`, falseExact: false, falseDetection: false };
  }
}

function record(a: Assertion, r: { pass: boolean; detail: string; falseExact: boolean; falseDetection: boolean }): void {
  outcomes.push({
    id: a.id,
    corpus: a.corpus,
    kind: a.kind,
    category: a.category,
    adversarial: a.adversarial,
    pass: r.pass,
    skipped: false,
    detail: r.detail,
    falseExact: r.falseExact,
    falseDetection: r.falseDetection,
    positiveBinding: a.kind === 'binding' && CLAIMS.has(a.expect?.resolution ?? ''),
  });
}

/** Every exact binding the provider emits on a judged corpus must match an assertion expecting it. */
function exactPrecision(snap: CapHandlerSnapshot, corpus: string): { correct: number; incorrect: number; unjudged: string[] } {
  const judged = file.assertions.filter((a) => a.corpus === corpus && a.at);
  let correct = 0;
  let incorrect = 0;
  const unjudged: string[] = [];
  for (const reg of snap.registrations) {
    const here = judged.filter(
      (a) => a.at!.file === reg.file && a.at!.line === reg.span.startLine && a.at!.column === reg.span.startColumn,
    );
    for (const b of reg.bindings.filter((x) => x.resolution === 'exact')) {
      if (here.length === 0) {
        unjudged.push(`${reg.id}|${b.event}|${b.target}`);
        continue;
      }
      const expected = here.some(
        (a) =>
          a.kind === 'binding' &&
          a.expect?.resolution === 'exact' &&
          (a.expect.service === undefined || a.expect.service === b.service) &&
          (a.expect.event === undefined || a.expect.event === b.event) &&
          (!('target' in (a.expect ?? {})) || a.expect.target === b.target),
      );
      if (expected) correct += 1;
      else incorrect += 1;
    }
  }
  return { correct, incorrect, unjudged };
}

const precision = { correct: 0, incorrect: 0, unjudged: [] as string[] };
const performance: Record<string, { p50: number; p95: number; runs: number }> = {};

function measure(label: string, fn: () => void, runs = 15): void {
  const samples: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const t0 = process.hrtime.bigint();
    fn();
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  samples.sort((x, y) => x - y);
  const at = (q: number) => samples[Math.min(samples.length - 1, Math.floor(q * samples.length))]!;
  performance[label] = { p50: Number(at(0.5).toFixed(2)), p95: Number(at(0.95).toFixed(2)), runs };
}

describe('F15.5 frozen handler corpus', () => {
  it('has at least 60 distinct assertions with the required positive/negative mix', () => {
    const ids = new Set(file.assertions.map((a) => a.id));
    expect(ids.size).toBe(file.assertions.length);
    expect(ids.size).toBeGreaterThanOrEqual(60);
    const positive = file.assertions.filter((a) => a.kind === 'binding' && CLAIMS.has(a.expect?.resolution ?? ''));
    const negative = file.assertions.filter((a) => a.adversarial);
    expect(positive.length).toBeGreaterThanOrEqual(20);
    expect(negative.length).toBeGreaterThanOrEqual(15);
  });

  for (const sample of ['orders-js', 'catalog-ts'] as const) {
    it(`scores ${sample}`, () => {
      const { snap } = stageSample(sample);
      for (const a of file.assertions.filter((x) => x.corpus === sample && !['freshness', 'context'].includes(x.kind))) {
        record(a, evaluate(snap, a));
      }
      const p = exactPrecision(snap, sample);
      precision.correct += p.correct;
      precision.incorrect += p.incorrect;
      precision.unjudged.push(...p.unjudged);
      expect(snap.runtimeProven).toBe(false);
      expect(JSON.stringify(snap)).not.toMatch(/FSSYNC_SENTINEL|BEGIN PRIVATE KEY/);
      measure(`import-${sample}`, () => stageSample(sample));
    });
  }

  it.skipIf(!authenticAvailable('bookshop'))('scores authentic Bookshop (provisioned)', () => {
    const { snap } = stageAuthentic('bookshop');
    for (const a of file.assertions.filter((x) => x.corpus === 'bookshop-authentic')) record(a, evaluate(snap, a));
    const p = exactPrecision(snap, 'bookshop-authentic');
    precision.correct += p.correct;
    precision.incorrect += p.incorrect;
    precision.unjudged.push(...p.unjudged);
    measure('import-bookshop', () => stageAuthentic('bookshop'), 5);
  });

  it.skipIf(!authenticAvailable('procurement'))('scores authentic procurement (provisioned)', () => {
    const { snap } = stageAuthentic('procurement');
    for (const a of file.assertions.filter((x) => x.corpus === 'procurement-authentic')) record(a, evaluate(snap, a));
  });

  it('freshness mutations (M01–M04)', () => {
    const byId = new Map(file.assertions.map((a) => [a.id, a]));
    const check = (id: string, fn: () => { pass: boolean; detail: string; falseExact?: boolean }) => {
      const a = byId.get(id)!;
      const r = fn();
      record(a, { falseExact: false, falseDetection: false, ...r });
    };

    check('M01', () => {
      const { root, snap, csn } = stageSample('orders-js');
      const reg = 'srv/orders-service.js#19:3#on';
      fs.appendFileSync(path.join(root, 'srv/lib/order-handlers.js'), '\n// edited body\n');
      const before = assessCapHandlerFreshness(root, snap, { csn });
      const reimported = handlers(root, 'f15-5-orders-js', csn, null);
      const after = assessCapHandlerFreshness(root, reimported, { csn });
      const pass =
        before.freshness === 'stale' &&
        before.csn === 'current' &&
        after.freshness === 'current' &&
        reimported.registrations.some((r) => r.id === reg) &&
        before.files.some((f) => f.file === 'srv/lib/order-handlers.js' && f.state === 'changed') &&
        before.staleRegistrationIds.includes(reg) &&
        after.files.every((f) => f.state === 'current');
      return { pass, detail: `before ${before.freshness} stale=${before.staleRegistrationIds.length}` };
    });

    check('M02', () => {
      const { root, snap } = stageSample('orders-js');
      fs.mkdirSync(path.join(root, 'legacy/archive'), { recursive: true });
      fs.renameSync(path.join(root, 'srv/orders-service.js'), path.join(root, 'legacy/archive/orders-service.moved.js'));
      const before = assessCapHandlerFreshness(root, snap, {});
      const models = importModels(root, 'model/model.csn.json', [], 'f15-5-orders-js');
      const after = handlers(root, 'f15-5-orders-js', models.csn, null);
      const claims = after.registrations.flatMap((r) => r.bindings).filter((b) => b.service === 'OrdersService' && CLAIMS.has(b.resolution));
      const pass =
        before.files.some((f) => f.file === 'srv/orders-service.js' && f.state === 'missing-source') && claims.length === 0;
      return { pass, detail: `missing-source=${before.files.some((f) => f.state === 'missing-source')} claims-after=${claims.length}`, falseExact: claims.length > 0 };
    });

    check('M03', () => {
      const { root, snap } = stageSample('orders-js');
      const csnPath = path.join(root, 'model/model.csn.json');
      const model = JSON.parse(fs.readFileSync(csnPath, 'utf8')) as { definitions: Record<string, { actions?: Record<string, unknown> }> };
      delete model.definitions['OrdersService.Orders']!.actions!.cancel;
      fs.writeFileSync(csnPath, JSON.stringify(model, null, 2));
      const models = importModels(root, 'model/model.csn.json', [], 'f15-5-orders-js');
      const before = assessCapHandlerFreshness(root, snap, { csn: models.csn });
      const after = handlers(root, 'f15-5-orders-js', models.csn, null);
      const b = after.registrations.find((r) => r.id === 'srv/orders-service.js#19:3#on')?.bindings[0];
      const pass = before.freshness === 'stale' && before.csn === 'stale' && b?.resolution === 'unresolved' && b.operation === undefined;
      return { pass, detail: `before csn=${before.csn} after=${b?.resolution}/${b?.reason}`, falseExact: b?.resolution === 'exact' };
    });

    check('M04', () => {
      const { root, snap } = stageSample('orders-js');
      const cdsPath = path.join(root, 'srv/orders-service.cds');
      fs.writeFileSync(cdsPath, fs.readFileSync(cdsPath, 'utf8').replace(/\bOrdersService\b/g, 'SalesOrdersService'));
      const csnPath = path.join(root, 'model/model.csn.json');
      fs.writeFileSync(csnPath, fs.readFileSync(csnPath, 'utf8').replace(/\bOrdersService\b/g, 'SalesOrdersService'));
      const models = importModels(root, 'model/model.csn.json', [], 'f15-5-orders-js');
      const before = assessCapHandlerFreshness(root, snap, { csn: models.csn });
      const after = handlers(root, 'f15-5-orders-js', models.csn, null);
      const svc = after.services.find((s) => s.service === 'SalesOrdersService');
      const old = after.registrations.flatMap((r) => r.bindings).filter((b) => b.service === 'OrdersService');
      const pass =
        before.csn === 'stale' && svc?.resolution === 'exact' && svc.authority === 'sibling-convention' && old.length === 0;
      return { pass, detail: `before csn=${before.csn} after ${svc?.resolution}/${svc?.authority} old=${old.length}` };
    });
  });

  afterAll(() => {
    const scored = outcomes.filter((o) => !o.skipped);
    const positives = scored.filter((o) => o.positiveBinding);
    const recall = positives.length === 0 ? 0 : positives.filter((o) => o.pass).length / positives.length;
    const exactPrecisionValue =
      precision.correct + precision.incorrect === 0 ? 0 : precision.correct / (precision.correct + precision.incorrect);
    const summary = {
      iteration: 'F15.5',
      assertionCount: file.assertions.length,
      executed: scored.length,
      notExecuted: file.assertions
        .filter((a) => !outcomes.some((o) => o.id === a.id))
        .map((a) => ({ id: a.id, reason: a.kind === 'context' ? 'scored by f15-5-handler-context-eval' : 'corpus not provisioned' })),
      passed: scored.filter((o) => o.pass).length,
      failed: scored.filter((o) => !o.pass).map((o) => ({ id: o.id, detail: o.detail })),
      supportedBindingRecall: Number(recall.toFixed(4)),
      positiveBindingAssertionsScored: positives.length,
      exactBindingPrecision: Number(exactPrecisionValue.toFixed(4)),
      exactBindings: { correct: precision.correct, incorrect: precision.incorrect, unjudged: precision.unjudged },
      adversarialFalseExact: scored.filter((o) => o.adversarial && o.falseExact).map((o) => o.id),
      falseCapDetections: scored.filter((o) => o.falseDetection).map((o) => o.id),
      performanceMs: performance,
      outcomes,
    };
    fs.mkdirSync(resultsDir, { recursive: true });
    fs.writeFileSync(path.join(resultsDir, 'handler-eval-results.json'), `${JSON.stringify(summary, null, 2)}\n`);
    console.log(JSON.stringify({ ...summary, outcomes: undefined }, null, 2));
  });
});

type MatrixCorpus = Assertion['corpus'];
type MatrixVariant = { readonly toolchain: 'cds-v9' | 'cds-v10'; readonly mode: 'ordinary' | 'location-enriched' };

const MATRIX_VARIANTS: readonly MatrixVariant[] = [
  { toolchain: 'cds-v9', mode: 'ordinary' },
  { toolchain: 'cds-v9', mode: 'location-enriched' },
  { toolchain: 'cds-v10', mode: 'ordinary' },
  { toolchain: 'cds-v10', mode: 'location-enriched' },
];

function matrixSource(corpus: MatrixCorpus): { checkout: string; generated: string; enriched: string } {
  switch (corpus) {
    case 'orders-js':
    case 'catalog-ts':
      return {
        checkout: path.join(fixturesRoot, 'samples', corpus),
        generated: path.join(evalRoot, 'generated/f15-5', corpus),
        enriched: path.join(evalRoot, 'generated-locations', `f15-5-${corpus}`),
      };
    case 'bookshop-authentic':
      return {
        checkout: authenticPaths.bookshop.checkout,
        generated: path.join(evalRoot, 'generated/bookshop'),
        enriched: path.join(evalRoot, 'generated-locations/bookshop'),
      };
    case 'procurement-authentic':
      return {
        checkout: authenticPaths.procurement.checkout,
        generated: path.join(evalRoot, 'generated/procurement'),
        enriched: path.join(evalRoot, 'generated-locations/procurement'),
      };
  }
}

function matrixCsn(corpus: MatrixCorpus, v: MatrixVariant): string {
  const src = matrixSource(corpus);
  return v.mode === 'ordinary'
    ? path.join(src.generated, v.toolchain === 'cds-v9' ? 'v9' : 'v10', 'model.csn.json')
    : path.join(src.enriched, v.toolchain, 'model.csn.json');
}

const MATRIX_CORPORA: readonly MatrixCorpus[] = ['orders-js', 'catalog-ts', 'bookshop-authentic', 'procurement-authentic'];
const matrixAvailable = MATRIX_CORPORA.every(
  (c) => fs.existsSync(matrixSource(c).checkout) && MATRIX_VARIANTS.every((v) => fs.existsSync(matrixCsn(c, v))),
);

describe('F15.5 toolchain/CSN-mode matrix (provisioned)', () => {
  it.skipIf(!matrixAvailable)('scores the frozen assertions against cds v9/v10 ordinary and location-enriched CSN', () => {
    const rows: Record<string, unknown>[] = [];
    for (const corpus of MATRIX_CORPORA) {
      const assertions = file.assertions.filter((a) => a.corpus === corpus && !['freshness', 'context'].includes(a.kind));
      for (const v of MATRIX_VARIANTS) {
        const label = `${corpus}-${v.toolchain}-${v.mode}`;
        const root = stage(matrixSource(corpus).checkout, label);
        const modelDir = path.join(root, '.fssync-eval-model');
        fs.mkdirSync(modelDir, { recursive: true });
        fs.copyFileSync(matrixCsn(corpus, v), path.join(modelDir, 'model.csn.json'));
        const ordinaryDir = path.dirname(matrixCsn(corpus, { toolchain: v.toolchain, mode: 'ordinary' }));
        for (const f of fs.readdirSync(ordinaryDir).filter((x) => x.endsWith('.edmx.xml'))) {
          fs.copyFileSync(path.join(ordinaryDir, f), path.join(modelDir, f));
        }
        const models = importModels(root, '.fssync-eval-model/model.csn.json', edmxFiles(root, '.fssync-eval-model'), label);
        const snap = handlers(root, label, models.csn, models.odata);
        const results = assertions.map((a) => ({ a, r: evaluate(snap, a) }));
        const p = exactPrecision(snap, corpus);
        const positives = results.filter(({ a }) => a.kind === 'binding' && CLAIMS.has(a.expect?.resolution ?? ''));
        rows.push({
          corpus,
          toolchain: v.toolchain,
          csnMode: v.mode,
          odataArtifacts: edmxFiles(root, '.fssync-eval-model').length,
          assertions: results.length,
          passed: results.filter(({ r }) => r.pass).length,
          failed: results.filter(({ r }) => !r.pass).map(({ a, r }) => ({ id: a.id, detail: r.detail })),
          positiveBindings: { passed: positives.filter(({ r }) => r.pass).length, total: positives.length },
          exactBindings: p,
          adversarialFalseExact: results.filter(({ a, r }) => a.adversarial && r.falseExact).map(({ a }) => a.id),
          falseCapDetections: results.filter(({ r }) => r.falseDetection).map(({ a }) => a.id),
          registrations: snap.registrations.length,
        });
      }
    }
    fs.mkdirSync(resultsDir, { recursive: true });
    fs.writeFileSync(
      path.join(resultsDir, 'handler-toolchain-matrix.json'),
      `${JSON.stringify({ iteration: 'F15.5', kind: 'toolchain-csn-mode-matrix', rows }, null, 2)}\n`,
    );
    const failures = rows.flatMap((row) =>
      (row.failed as { id: string; detail: string }[]).map((f) => `${row.corpus}/${row.toolchain}/${row.csnMode} ${f.id}: ${f.detail}`),
    );
    expect(failures).toEqual([]);
    expect(rows.flatMap((row) => row.adversarialFalseExact as string[])).toEqual([]);
    expect(rows.flatMap((row) => row.falseCapDetections as string[])).toEqual([]);
    expect(rows.every((row) => (row.exactBindings as { incorrect: number }).incorrect === 0)).toBe(true);
  });
});

describe('F15.5 targets', () => {
  it('meets frozen targets on every executed assertion', () => {
    // Runs after the corpus describe block (same file, sequential).
    const scored = outcomes.filter((o) => !o.skipped);
    const positives = scored.filter((o) => o.positiveBinding);
    const recall = positives.filter((o) => o.pass).length / Math.max(1, positives.length);
    const exactPrecisionValue = precision.correct / Math.max(1, precision.correct + precision.incorrect);
    expect(scored.filter((o) => !o.pass).map((o) => `${o.id}: ${o.detail}`)).toEqual([]);
    expect(recall).toBeGreaterThanOrEqual(file.targets.supportedBindingRecall);
    expect(exactPrecisionValue).toBeGreaterThanOrEqual(file.targets.exactBindingPrecision);
    expect(precision.unjudged).toEqual([]);
    expect(scored.filter((o) => o.adversarial && o.falseExact).length).toBe(file.targets.adversarialFalseExact);
    expect(scored.filter((o) => o.falseDetection).length).toBe(file.targets.falseCapDetections);
  });
});
