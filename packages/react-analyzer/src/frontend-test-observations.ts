import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  Node,
  Project,
  SyntaxKind,
  type CallExpression,
  type Expression,
  type SourceFile,
} from 'ts-morph';
import ts from 'typescript';
import { listFrontendTestFiles } from './files.js';
import { relativePosix } from './project.js';
import type { AnalyzeOptions } from './types.js';

export const FRONTEND_TEST_FRAMEWORK_IDS = [
  'vitest',
  'jest',
  'react-testing-library',
  'playwright',
  'unknown',
  'unsupported',
] as const;
export type FrontendTestFrameworkId = (typeof FRONTEND_TEST_FRAMEWORK_IDS)[number];

export const FRONTEND_FRAMEWORK_IDENTITY_KINDS = [
  'confirmed',
  'inferred',
  'ambiguous',
  'unknown',
] as const;
export type FrontendFrameworkIdentityKind = (typeof FRONTEND_FRAMEWORK_IDENTITY_KINDS)[number];

export interface FrontendTestSpan {
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}

export interface FrontendSuiteObservation {
  readonly localId: string;
  readonly name: string;
  readonly parentLocalId?: string;
  readonly file: string;
  readonly span: FrontendTestSpan;
  readonly contentHash: string;
  readonly parameterized?: {
    readonly label: string;
    readonly staticRowCount?: number;
    readonly unresolvedReason?: string;
  };
}

export interface FrontendTestCaseObservation {
  readonly localId: string;
  readonly name: string;
  readonly suiteLocalId?: string;
  readonly file: string;
  readonly symbolName: string;
  readonly span: FrontendTestSpan;
  readonly contentHash: string;
  readonly modifiers: {
    readonly skipped: boolean;
    readonly focused: boolean;
    readonly todo: boolean;
    readonly concurrent: boolean;
  };
  readonly parameterized?: {
    readonly label: string;
    readonly staticRowCount?: number;
    readonly parameterShapeFingerprint?: string;
    readonly unresolvedReason?: string;
  };
  readonly discoveryStatus:
    | 'observed-static'
    | 'partial'
    | 'unsupported-dynamic'
    | 'ambiguous-identity'
    | 'unresolved';
  readonly limitations: readonly string[];
}

export interface FrontendAssertionObservation {
  readonly localId: string;
  readonly testCaseLocalId: string | null;
  readonly ownership: 'direct' | 'helper-unresolved' | 'unowned';
  readonly matcher: string;
  readonly category:
    | 'equality'
    | 'truthiness'
    | 'exception'
    | 'mock-interaction'
    | 'ui-behavior'
    | 'other'
    | 'unresolved'
    | 'unsupported';
  readonly polarity: 'positive' | 'negative' | 'unknown';
  readonly asyncModifier?: 'resolves' | 'rejects';
  readonly actualExpression?: string;
  readonly expectedExpression?: string;
  readonly file: string;
  readonly span: FrontendTestSpan;
  readonly contentHash: string;
  readonly evidenceText: string;
  readonly analysisClassification:
    | 'observed-source'
    | 'partially-resolved'
    | 'unresolved-semantics'
    | 'unsupported-framework';
  readonly unresolvedReason?: string;
  readonly limitations: readonly string[];
}

export interface FrontendLifecycleObservation {
  readonly localId: string;
  readonly kind: 'beforeEach' | 'beforeAll' | 'afterEach' | 'afterAll';
  readonly suiteLocalId?: string;
  readonly file: string;
  readonly span: FrontendTestSpan;
  readonly contentHash: string;
  readonly limitations: readonly string[];
}

export interface FrontendInvocationObservation {
  readonly localId: string;
  readonly testCaseLocalId: string | null;
  readonly kind:
    | 'render'
    | 'hook-render'
    | 'user-event'
    | 'mock-setup'
    | 'mock-return'
    | 'function-call'
    | 'http-request'
    | 'unresolved';
  readonly expression: string;
  readonly file: string;
  readonly span: FrontendTestSpan;
  readonly contentHash: string;
  readonly limitations: readonly string[];
}

export interface FrontendTestDiagnosticObservation {
  readonly code: string;
  readonly message: string;
  readonly file?: string;
  readonly severity: 'info' | 'warning' | 'error';
}

export interface FrontendTestFileObservation {
  readonly file: string;
  readonly sourceFileHash: string;
  readonly frameworks: readonly {
    readonly id: FrontendTestFrameworkId;
    readonly identity: FrontendFrameworkIdentityKind;
    readonly evidence: string;
  }[];
  readonly suites: readonly FrontendSuiteObservation[];
  readonly testCases: readonly FrontendTestCaseObservation[];
  readonly assertions: readonly FrontendAssertionObservation[];
  readonly lifecycle: readonly FrontendLifecycleObservation[];
  readonly invocations: readonly FrontendInvocationObservation[];
  readonly diagnostics: readonly FrontendTestDiagnosticObservation[];
}

export interface FrontendTestObservationResult {
  readonly files: readonly FrontendTestFileObservation[];
  readonly filesAnalyzed: number;
  readonly filesDiscovered: number;
}

const VITEST_MODULES = new Set(['vitest', 'vitest/globals']);
const JEST_MODULES = new Set(['@jest/globals', '@jest/globals.js', 'jest']);
const RTL_MODULES = new Set([
  '@testing-library/react',
  '@testing-library/react/pure',
  '@testing-library/jest-dom',
  '@testing-library/user-event',
]);
const PLAYWRIGHT_MODULES = new Set(['@playwright/test', 'playwright']);

const KNOWN_MATCHERS: Record<string, FrontendAssertionObservation['category']> = {
  toBe: 'equality',
  toEqual: 'equality',
  toStrictEqual: 'equality',
  toBeTruthy: 'truthiness',
  toBeFalsy: 'truthiness',
  toBeNull: 'truthiness',
  toBeUndefined: 'truthiness',
  toBeDefined: 'truthiness',
  toContain: 'equality',
  toHaveLength: 'equality',
  toMatchObject: 'equality',
  toBeGreaterThan: 'equality',
  toBeGreaterThanOrEqual: 'equality',
  toBeLessThan: 'equality',
  toBeLessThanOrEqual: 'equality',
  toThrow: 'exception',
  toHaveBeenCalled: 'mock-interaction',
  toHaveBeenCalledTimes: 'mock-interaction',
  toHaveBeenCalledWith: 'mock-interaction',
  toBeInTheDocument: 'ui-behavior',
  toBeVisible: 'ui-behavior',
  toBeDisabled: 'ui-behavior',
  toBeEnabled: 'ui-behavior',
  toHaveTextContent: 'ui-behavior',
  toHaveValue: 'ui-behavior',
  toHaveAttribute: 'ui-behavior',
  toBeChecked: 'ui-behavior',
};

interface BindingMap {
  describe: Set<string>;
  test: Set<string>;
  it: Set<string>;
  expect: Set<string>;
  beforeEach: Set<string>;
  beforeAll: Set<string>;
  afterEach: Set<string>;
  afterAll: Set<string>;
  vi: Set<string>;
  jest: Set<string>;
  render: Set<string>;
  renderHook: Set<string>;
  userEvent: Set<string>;
  /** Local/relative import bindings — candidates for subject-under-test calls. */
  localImports: Set<string>;
}

/**
 * Static Vitest/Jest/RTL test observations. Does not execute tests or load plugins.
 * Production `analyzeFrontend` / `listFrontendFiles` behavior is unchanged.
 */
export function extractFrontendTestObservations(
  options: AnalyzeOptions,
): FrontendTestObservationResult {
  const files = listFrontendTestFiles(options.frontendRoot, options.include, options.exclude);
  const { project, fileHashesByPath } = openFrontendTestProject(options, files);
  const out: FrontendTestFileObservation[] = [];

  for (const abs of files) {
    const sf = project.getSourceFile(abs);
    if (!sf) continue;
    const rel = relativePosix(options.frontendRoot, abs);
    const fileHash = fileHashesByPath.get(path.resolve(abs)) ?? '';
    out.push(analyzeTestSourceFile(sf, rel, fileHash));
  }

  out.sort((a, b) => a.file.localeCompare(b.file));
  return { files: out, filesAnalyzed: out.length, filesDiscovered: files.length };
}

function openFrontendTestProject(
  options: AnalyzeOptions,
  files: string[],
): {
  project: Project;
  fileHashesByPath: ReadonlyMap<string, string>;
} {
  const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    incremental: false,
    skipLibCheck: true,
    esModuleInterop: true,
  };
  if (options.tsconfigPath && fs.existsSync(options.tsconfigPath)) {
    const read = ts.readConfigFile(options.tsconfigPath, ts.sys.readFile);
    if (!read.error) {
      const parsed = ts.parseJsonConfigFileContent(
        read.config,
        ts.sys,
        path.dirname(options.tsconfigPath),
        undefined,
        options.tsconfigPath,
      );
      Object.assign(compilerOptions, parsed.options, {
        noEmit: true,
        incremental: false,
        composite: false,
        plugins: undefined,
      });
    }
  }
  const project = new Project({
    compilerOptions,
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: true,
  });
  const fileHashesByPath = new Map<string, string>();
  for (const file of files) {
    const rawBytes = fs.readFileSync(file);
    fileHashesByPath.set(path.resolve(file), createHash('sha256').update(rawBytes).digest('hex'));
    const text = rawBytes.toString('utf8').replace(/^\uFEFF/, '');
    project.createSourceFile(file, text, { overwrite: true });
  }
  return { project, fileHashesByPath };
}

function emptyBindings(): BindingMap {
  return {
    describe: new Set(),
    test: new Set(),
    it: new Set(),
    expect: new Set(),
    beforeEach: new Set(),
    beforeAll: new Set(),
    afterEach: new Set(),
    afterAll: new Set(),
    vi: new Set(),
    jest: new Set(),
    render: new Set(),
    renderHook: new Set(),
    userEvent: new Set(),
    localImports: new Set(),
  };
}

function analyzeTestSourceFile(
  sf: SourceFile,
  file: string,
  sourceFileHash: string,
): FrontendTestFileObservation {
  const frameworks: Array<FrontendTestFileObservation['frameworks'][number]> = [];
  const diagnostics: FrontendTestDiagnosticObservation[] = [];
  const bindings = emptyBindings();
  collectImportBindings(sf, bindings, frameworks, diagnostics);

  const hasFrameworkApi =
    bindings.describe.size + bindings.test.size + bindings.it.size + bindings.expect.size > 0;

  const suites: FrontendSuiteObservation[] = [];
  const testCases: FrontendTestCaseObservation[] = [];
  const assertions: FrontendAssertionObservation[] = [];
  const lifecycle: FrontendLifecycleObservation[] = [];
  const invocations: FrontendInvocationObservation[] = [];

  const suiteByCall = new Map<CallExpression, string>();
  const testByCall = new Map<CallExpression, string>();

  let suiteCounter = 0;
  let testCounter = 0;
  let assertCounter = 0;
  let lifeCounter = 0;
  let invCounter = 0;

  if (hasFrameworkApi) {
    const allCalls = sf.getDescendantsOfKind(SyntaxKind.CallExpression);

    // Pass 1: suites and tests (ordered by source position for deterministic ids)
    const frameworkCalls = allCalls
      .map((call) => ({ call, api: resolveFrameworkCall(call, bindings) }))
      .filter((x): x is { call: CallExpression; api: NonNullable<typeof x.api> } => x.api !== null)
      // Skip `test.each(table)` when it is only the callee of `test.each(table)(title, fn)`.
      .filter(({ call }) => {
        const parent = call.getParent();
        return !(Node.isCallExpression(parent) && parent.getExpression() === call);
      })
      .sort((a, b) => a.call.getStart() - b.call.getStart());

    for (const { call, api } of frameworkCalls) {
      if (api.kind === 'describe') {
        suiteCounter += 1;
        const localId = `suite:${file}:${suiteCounter}`;
        suiteByCall.set(call, localId);
        const title = staticStringArg(firstTitleArg(call));
        const parentCall = findEnclosingDescribe(call, bindings, suiteByCall);
        const parameterized = api.each ? parseEachMeta(call) : undefined;
        suites.push({
          localId,
          name: title ?? '<dynamic-suite-name>',
          parentLocalId: parentCall ? suiteByCall.get(parentCall) : undefined,
          file,
          span: spanOf(call),
          contentHash: hashText(call.getText()),
          parameterized,
        });
        continue;
      }

      if (api.kind === 'test' || api.kind === 'it') {
        testCounter += 1;
        const localId = `test:${file}:${testCounter}`;
        testByCall.set(call, localId);
        const title = staticStringArg(firstTitleArg(call));
        const limitations: string[] = [];
        let discoveryStatus: FrontendTestCaseObservation['discoveryStatus'] = 'observed-static';
        if (!title) {
          discoveryStatus = 'unsupported-dynamic';
          limitations.push('Test name is not a static string literal.');
        }
        const parameterized = api.each ? parseEachMeta(call) : undefined;
        if (parameterized?.unresolvedReason) {
          if (discoveryStatus === 'observed-static') discoveryStatus = 'partial';
          limitations.push(parameterized.unresolvedReason);
        }
        const parentDescribe = findEnclosingDescribe(call, bindings, suiteByCall);
        testCases.push({
          localId,
          name: title ?? '<dynamic-test-name>',
          suiteLocalId: parentDescribe ? suiteByCall.get(parentDescribe) : undefined,
          file,
          symbolName: title ?? '<dynamic-test-name>',
          span: spanOf(call),
          contentHash: hashText(call.getText()),
          modifiers: {
            skipped: api.skipped,
            focused: api.focused,
            todo: api.todo,
            concurrent: api.concurrent,
          },
          parameterized,
          discoveryStatus,
          limitations,
        });
        continue;
      }

      if (
        api.kind === 'beforeEach' ||
        api.kind === 'beforeAll' ||
        api.kind === 'afterEach' ||
        api.kind === 'afterAll'
      ) {
        lifeCounter += 1;
        const parentDescribe = findEnclosingDescribe(call, bindings, suiteByCall);
        lifecycle.push({
          localId: `life:${file}:${lifeCounter}`,
          kind: api.kind,
          suiteLocalId: parentDescribe ? suiteByCall.get(parentDescribe) : undefined,
          file,
          span: spanOf(call),
          contentHash: hashText(call.getText()),
          limitations: ['Lifecycle observation is declaration-only; execution is not claimed.'],
        });
      }
    }

    // Pass 2: assertions and invocations
    for (const call of allCalls) {
      if (isMatcherExpectCall(call, bindings)) {
        assertCounter += 1;
        const ownerTest = findEnclosingTest(call, bindings, testByCall);
        const parsed = parseExpectAssertion(call, bindings);
        assertions.push({
          localId: `assert:${file}:${assertCounter}`,
          testCaseLocalId: ownerTest ? (testByCall.get(ownerTest) ?? null) : null,
          ownership: ownerTest ? 'direct' : 'helper-unresolved',
          ...parsed,
          file,
          span: spanOf(call),
          contentHash: hashText(call.getText()),
          evidenceText: truncate(call.getText(), 200),
          limitations: ownerTest
            ? parsed.limitations
            : [
                ...parsed.limitations,
                'Assertion appears outside a direct test callback; ownership is unresolved.',
              ],
        });
        continue;
      }

      const ownerTest = findEnclosingTest(call, bindings, testByCall);
      const inv = classifyInvocation(call, bindings);
      if (inv && ownerTest) {
        invCounter += 1;
        invocations.push({
          localId: `inv:${file}:${invCounter}`,
          testCaseLocalId: testByCall.get(ownerTest) ?? null,
          kind: inv.kind,
          expression: truncate(call.getText(), 160),
          file,
          span: spanOf(call),
          contentHash: hashText(call.getText()),
          limitations: inv.limitations,
        });
      }
    }
  }

  if (frameworks.length === 0) {
    frameworks.push({
      id: 'unknown',
      identity: 'unknown',
      evidence: 'No recognized test framework import',
    });
    diagnostics.push({
      code: 'TEST_FRAMEWORK_UNKNOWN',
      message: 'No Vitest/Jest/Playwright import evidence in file',
      file,
      severity: 'info',
    });
  }

  suites.sort((a, b) => a.localId.localeCompare(b.localId));
  testCases.sort((a, b) => a.localId.localeCompare(b.localId));
  assertions.sort((a, b) => a.localId.localeCompare(b.localId));
  lifecycle.sort((a, b) => a.localId.localeCompare(b.localId));
  invocations.sort((a, b) => a.localId.localeCompare(b.localId));

  return {
    file,
    sourceFileHash,
    frameworks,
    suites,
    testCases,
    assertions,
    lifecycle,
    invocations,
    diagnostics,
  };
}

function collectImportBindings(
  sf: SourceFile,
  bindings: BindingMap,
  frameworks: Array<FrontendTestFileObservation['frameworks'][number]>,
  diagnostics: FrontendTestDiagnosticObservation[],
): void {
  let vitest = false;
  let jestFw = false;
  let rtl = false;
  let playwright = false;

  for (const decl of sf.getImportDeclarations()) {
    const mod = decl.getModuleSpecifierValue();
    const isVitest = VITEST_MODULES.has(mod);
    const isJest = JEST_MODULES.has(mod);
    const isRtl = RTL_MODULES.has(mod);
    const isPw = PLAYWRIGHT_MODULES.has(mod);
    if (isVitest) vitest = true;
    if (isJest) jestFw = true;
    if (isRtl) rtl = true;
    if (isPw) playwright = true;

    const isLocal =
      mod.startsWith('.') || mod.startsWith('/') || mod.startsWith('~/') || mod.startsWith('@/');

    if (!isVitest && !isJest && !isRtl && !isPw && !isLocal) continue;

    for (const named of decl.getNamedImports()) {
      const imported = named.getNameNode().getText();
      const local = named.getAliasNode()?.getText() ?? imported;
      if (isLocal) {
        bindings.localImports.add(local);
        continue;
      }
      bindName(bindings, imported, local);
    }

    if (isLocal) {
      const ns = decl.getNamespaceImport()?.getText();
      if (ns) bindings.localImports.add(ns);
      const def = decl.getDefaultImport()?.getText();
      if (def) bindings.localImports.add(def);
    }
  }

  if (vitest) {
    frameworks.push({ id: 'vitest', identity: 'confirmed', evidence: 'import from vitest' });
  }
  if (jestFw) {
    frameworks.push({
      id: 'jest',
      identity: 'confirmed',
      evidence: 'import from jest/@jest/globals',
    });
  }
  if (rtl) {
    frameworks.push({
      id: 'react-testing-library',
      identity: 'confirmed',
      evidence: 'import from @testing-library/*',
    });
  }
  if (playwright) {
    frameworks.push({
      id: 'playwright',
      identity: 'confirmed',
      evidence: 'import from @playwright/test',
    });
    diagnostics.push({
      code: 'TEST_FRAMEWORK_UNSUPPORTED_E2E',
      message: 'Playwright identified; comprehensive E2E analysis is unsupported in F10.2',
      severity: 'warning',
    });
  }
  if (vitest && jestFw) {
    diagnostics.push({
      code: 'TEST_FRAMEWORK_AMBIGUOUS',
      message: 'Both Vitest and Jest imports present; preserving both identities',
      severity: 'info',
    });
  }
}

function bindName(bindings: BindingMap, imported: string, local: string): void {
  switch (imported) {
    case 'describe':
      bindings.describe.add(local);
      break;
    case 'test':
      bindings.test.add(local);
      break;
    case 'it':
      bindings.it.add(local);
      break;
    case 'expect':
      bindings.expect.add(local);
      break;
    case 'beforeEach':
      bindings.beforeEach.add(local);
      break;
    case 'beforeAll':
      bindings.beforeAll.add(local);
      break;
    case 'afterEach':
      bindings.afterEach.add(local);
      break;
    case 'afterAll':
      bindings.afterAll.add(local);
      break;
    case 'vi':
      bindings.vi.add(local);
      break;
    case 'jest':
      bindings.jest.add(local);
      break;
    case 'render':
      bindings.render.add(local);
      break;
    case 'renderHook':
      bindings.renderHook.add(local);
      break;
    case 'userEvent':
      bindings.userEvent.add(local);
      break;
    default:
      break;
  }
}

function resolveFrameworkCall(
  call: CallExpression,
  bindings: BindingMap,
): {
  kind: 'describe' | 'test' | 'it' | 'beforeEach' | 'beforeAll' | 'afterEach' | 'afterAll';
  skipped: boolean;
  focused: boolean;
  todo: boolean;
  concurrent: boolean;
  each: boolean;
} | null {
  // Handle describe.each(...)(title, fn): outer call expression is itself a CallExpression.
  let expr: Expression = call.getExpression();
  let each = false;
  if (Node.isCallExpression(expr)) {
    // title call whose callee is describe.each(...)
    const inner = expr.getExpression();
    const chain = propertyAccessNames(inner);
    if (chain.length >= 2 && chain[chain.length - 1] === 'each') {
      each = true;
      expr = inner;
    } else {
      return null;
    }
  }

  if (Node.isIdentifier(expr)) {
    const name = expr.getText();
    if (bindings.describe.has(name)) {
      return { kind: 'describe', skipped: false, focused: false, todo: false, concurrent: false, each };
    }
    if (bindings.test.has(name)) {
      return { kind: 'test', skipped: false, focused: false, todo: false, concurrent: false, each };
    }
    if (bindings.it.has(name)) {
      return { kind: 'it', skipped: false, focused: false, todo: false, concurrent: false, each };
    }
    if (bindings.beforeEach.has(name)) {
      return { kind: 'beforeEach', skipped: false, focused: false, todo: false, concurrent: false, each: false };
    }
    if (bindings.beforeAll.has(name)) {
      return { kind: 'beforeAll', skipped: false, focused: false, todo: false, concurrent: false, each: false };
    }
    if (bindings.afterEach.has(name)) {
      return { kind: 'afterEach', skipped: false, focused: false, todo: false, concurrent: false, each: false };
    }
    if (bindings.afterAll.has(name)) {
      return { kind: 'afterAll', skipped: false, focused: false, todo: false, concurrent: false, each: false };
    }
    return null;
  }

  const chain = propertyAccessNames(expr);
  if (chain.length < 2) return null;
  const root = chain[0]!;
  const mods = new Set(chain.slice(1));
  let kind: 'describe' | 'test' | 'it' | null = null;
  if (bindings.describe.has(root)) kind = 'describe';
  else if (bindings.test.has(root)) kind = 'test';
  else if (bindings.it.has(root)) kind = 'it';
  if (!kind) return null;
  return {
    kind,
    skipped: mods.has('skip'),
    focused: mods.has('only'),
    todo: mods.has('todo'),
    concurrent: mods.has('concurrent'),
    each: each || mods.has('each'),
  };
}

function propertyAccessNames(expr: Expression): string[] {
  const parts: string[] = [];
  let current: Expression | undefined = expr;
  while (current) {
    if (Node.isIdentifier(current)) {
      parts.unshift(current.getText());
      break;
    }
    if (Node.isPropertyAccessExpression(current)) {
      parts.unshift(current.getName());
      current = current.getExpression();
      continue;
    }
    break;
  }
  return parts;
}

function parseEachMeta(call: CallExpression): FrontendTestCaseObservation['parameterized'] {
  const expr = call.getExpression();
  if (!Node.isCallExpression(expr)) {
    // test.each`...` tagged template — unsupported expansion
    return {
      label: 'each',
      unresolvedReason: 'Parameterized each() form not statically expanded',
    };
  }
  const tableArg = expr.getArguments()[0];
  if (!tableArg) {
    return { label: 'each', unresolvedReason: 'Missing each() table argument' };
  }
  if (Node.isArrayLiteralExpression(tableArg)) {
    const rows = tableArg.getElements();
    const allStatic = rows.every((el) => isStaticTableElement(el));
    if (allStatic) {
      return {
        label: 'each',
        staticRowCount: rows.length,
        parameterShapeFingerprint: `each-rows:${rows.length}`,
      };
    }
  }
  return {
    label: 'each',
    unresolvedReason: 'Dynamic or non-literal each() table — rows not expanded',
  };
}

function isStaticTableElement(el: Node): boolean {
  return (
    Node.isArrayLiteralExpression(el) ||
    Node.isStringLiteral(el) ||
    Node.isNumericLiteral(el) ||
    Node.isPrefixUnaryExpression(el) ||
    el.getKind() === SyntaxKind.TrueKeyword ||
    el.getKind() === SyntaxKind.FalseKeyword ||
    Node.isObjectLiteralExpression(el) ||
    Node.isNoSubstitutionTemplateLiteral(el)
  );
}

function firstTitleArg(call: CallExpression): Node | undefined {
  return call.getArguments()[0];
}

function findEnclosingDescribe(
  node: Node,
  bindings: BindingMap,
  suiteByCall: Map<CallExpression, string>,
): CallExpression | undefined {
  let current: Node | undefined = node.getParent();
  while (current) {
    if (Node.isCallExpression(current) && suiteByCall.has(current)) {
      const api = resolveFrameworkCall(current, bindings);
      if (api?.kind === 'describe') return current;
    }
    current = current.getParent();
  }
  return undefined;
}

function findEnclosingTest(
  node: Node,
  bindings: BindingMap,
  testByCall: Map<CallExpression, string>,
): CallExpression | undefined {
  let current: Node | undefined = node.getParent();
  while (current) {
    if (Node.isCallExpression(current) && testByCall.has(current)) {
      const api = resolveFrameworkCall(current, bindings);
      if (api?.kind === 'test' || api?.kind === 'it') return current;
    }
    current = current.getParent();
  }
  return undefined;
}

function isMatcherExpectCall(call: CallExpression, bindings: BindingMap): boolean {
  // Match expect(x).toBe(y) / expect(x).not.resolves.toEqual(z)
  // The CallExpression is the matcher call (toBe), not expect itself.
  let current: Expression = call.getExpression();
  const names: string[] = [];
  while (Node.isPropertyAccessExpression(current)) {
    names.unshift(current.getName());
    current = current.getExpression();
  }
  if (!Node.isCallExpression(current)) return false;
  const callee = current.getExpression();
  if (!Node.isIdentifier(callee) || !bindings.expect.has(callee.getText())) return false;
  if (names.length === 0) return false;
  // Exclude intermediate .not / .resolves / .rejects property accesses that are not calls
  return true;
}

function parseExpectAssertion(
  call: CallExpression,
  bindings: BindingMap,
): Pick<
  FrontendAssertionObservation,
  | 'matcher'
  | 'category'
  | 'polarity'
  | 'asyncModifier'
  | 'actualExpression'
  | 'expectedExpression'
  | 'analysisClassification'
  | 'unresolvedReason'
  | 'limitations'
> {
  const chain: string[] = [];
  let current: Expression = call.getExpression();
  let expectCall: CallExpression | undefined;

  while (true) {
    if (Node.isPropertyAccessExpression(current)) {
      chain.unshift(current.getName());
      current = current.getExpression();
      continue;
    }
    if (Node.isCallExpression(current)) {
      const callee = current.getExpression();
      if (Node.isIdentifier(callee) && bindings.expect.has(callee.getText())) {
        expectCall = current;
      }
      break;
    }
    break;
  }

  const matcher = chain.filter((n) => n !== 'not' && n !== 'resolves' && n !== 'rejects').at(-1) ??
    chain[chain.length - 1] ??
    'unknown';
  const polarity = chain.includes('not') ? 'negative' : 'positive';
  const asyncModifier = chain.includes('rejects')
    ? 'rejects'
    : chain.includes('resolves')
      ? 'resolves'
      : undefined;

  const actual = expectCall?.getArguments()[0]?.getText();
  const expected = call.getArguments()[0]?.getText();
  const category = KNOWN_MATCHERS[matcher];

  if (!category) {
    return {
      matcher,
      category: 'unsupported',
      polarity,
      asyncModifier,
      actualExpression: actual ? truncate(actual, 120) : undefined,
      expectedExpression: expected ? truncate(expected, 120) : undefined,
      analysisClassification: 'unresolved-semantics',
      unresolvedReason: `Unknown or custom matcher: ${matcher}`,
      limitations: ['Custom matchers are not executed or interpreted.'],
    };
  }

  return {
    matcher,
    category,
    polarity,
    asyncModifier,
    actualExpression: actual ? truncate(actual, 120) : undefined,
    expectedExpression: expected ? truncate(expected, 120) : undefined,
    analysisClassification: 'observed-source',
    limitations: [],
  };
}

function classifyInvocation(
  call: CallExpression,
  bindings: BindingMap,
): { kind: FrontendInvocationObservation['kind']; limitations: readonly string[] } | null {
  const expr = call.getExpression();
  if (Node.isIdentifier(expr)) {
    const name = expr.getText();
    if (bindings.render.has(name)) {
      return { kind: 'render', limitations: ['Render call observed; runtime DOM not executed.'] };
    }
    if (bindings.renderHook.has(name)) {
      return { kind: 'hook-render', limitations: ['renderHook observed; hooks are not executed.'] };
    }
    if (name === 'fetch') {
      return { kind: 'http-request', limitations: ['HTTP call expression observed; not executed.'] };
    }
    if (bindings.localImports.has(name)) {
      return {
        kind: 'function-call',
        limitations: ['Imported symbol invocation observed; not executed.'],
      };
    }
  }

  if (Node.isPropertyAccessExpression(expr)) {
    const obj = expr.getExpression();
    const prop = expr.getName();
    if (Node.isIdentifier(obj)) {
      const root = obj.getText();
      if ((bindings.vi.has(root) || bindings.jest.has(root)) && (prop === 'fn' || prop === 'spyOn')) {
        return {
          kind: 'mock-setup',
          limitations: ['Mock setup is not proof of real dependency execution.'],
        };
      }
      if (bindings.userEvent.has(root)) {
        return { kind: 'user-event', limitations: ['User event declaration only.'] };
      }
      if (bindings.localImports.has(root) || bindings.localImports.has(prop)) {
        return {
          kind: 'function-call',
          limitations: ['Imported symbol property invocation observed; not executed.'],
        };
      }
    }
    if (prop === 'mockReturnValue' || prop === 'mockResolvedValue' || prop === 'mockImplementation') {
      return {
        kind: 'mock-return',
        limitations: ['Mock return configuration is not an assertion.'],
      };
    }
  }

  return null;
}

function staticStringArg(arg: Node | undefined): string | undefined {
  if (!arg) return undefined;
  if (Node.isStringLiteral(arg) || Node.isNoSubstitutionTemplateLiteral(arg)) {
    return arg.getLiteralText();
  }
  return undefined;
}

function spanOf(node: Node): FrontendTestSpan {
  const sf = node.getSourceFile();
  const start = sf.getLineAndColumnAtPos(node.getStart());
  const end = sf.getLineAndColumnAtPos(node.getEnd());
  return {
    startLine: start.line,
    startColumn: start.column,
    endLine: end.line,
    endColumn: end.column,
  };
}

function hashText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}
