import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ts } from 'ts-morph';
import {
  Node,
  Project,
  SyntaxKind,
  type CallExpression,
  type ClassDeclaration,
  type ClassExpression,
  type BinaryExpression,
  type BindingElement,
  type Expression,
  type ParameterDeclaration,
  type SourceFile,
  type VariableDeclaration,
} from 'ts-morph';
import { AnalyzerError } from './errors.js';

/**
 * Static CAP Node.js handler registration observations (F15.5).
 *
 * Parses project-local JS/TS source into an in-memory TypeScript project. It
 * never loads, imports, requires or evaluates analyzed code, never reads the
 * project's tsconfig (so no compiler plugins), and never follows symlinks.
 * Observations are syntactic: service identity, target and model binding are
 * decided later against CSN evidence by `@fssync/intelligence`.
 */

export const CAP_HANDLER_OBSERVATION_SCHEMA_VERSION = '1.0.0' as const;

export const CAP_HANDLER_PHASES = ['before', 'on', 'after'] as const;
export type CapHandlerPhase = (typeof CAP_HANDLER_PHASES)[number];

export interface CapSourceSpan {
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}

export type CapScopeKind = 'service-class' | 'impl-function';

export type CapScopeExportForm =
  | 'module-exports'
  | 'export-default'
  | 'export-object-key'
  | 'not-exported';

export type CapBaseClassEvidence =
  | 'require-binding'
  | 'import-binding'
  | 'global-cds'
  | 'local-subclass';

export interface CapImplScopeObservation {
  readonly id: string;
  readonly kind: CapScopeKind;
  readonly exportForm: CapScopeExportForm;
  /** Property key when exported as `module.exports = { Key: ... }`. */
  readonly exportKey?: string;
  readonly name?: string;
  /** `cds.ApplicationService`, `cds.Service`, or a local base class name. */
  readonly baseClass?: string;
  readonly baseClassEvidence?: CapBaseClassEvidence;
  /** True when wrapped in `cds.service.impl(...)` (identity wrapper upstream). */
  readonly serviceImplWrapper: boolean;
  readonly span: CapSourceSpan;
}

export type CapReceiverKind =
  | 'this-class-init'
  | 'this-impl-function'
  | 'impl-parameter'
  | 'alias'
  | 'chained';

export type CapSelectorForm =
  | 'absent'
  | 'literal'
  | 'list'
  | 'wildcard'
  | 'const-alias'
  | 'entities-member'
  | 'cds-entities-member'
  | 'actions-member'
  | 'events-member'
  | 'dynamic';

export interface CapSelectorObservation {
  readonly form: CapSelectorForm;
  /** Static values (literal strings, or member names for *-member forms). */
  readonly values: readonly string[];
  /** Namespace literal for `cds.entities('<ns>')` member references. */
  readonly namespace?: string;
  /** Bounded source text of the argument; untrusted source data. */
  readonly text: string;
  readonly unresolvedReason?: string;
}

export type CapCallbackForm =
  | 'inline-arrow'
  | 'inline-function'
  | 'local-function'
  | 'local-variable'
  | 'class-method'
  | 'imported'
  | 'unresolved';

export interface CapCallbackBodyEvidence {
  readonly requestParameter?: string;
  readonly reqDataFields: readonly string[];
  readonly reqMembers: readonly string[];
  readonly entityReferences: readonly string[];
}

export interface CapCallbackObservation {
  readonly form: CapCallbackForm;
  readonly name?: string;
  /** Project-relative file holding the implementation. */
  readonly file?: string;
  /** Implementation (function) declaration span. */
  readonly span?: CapSourceSpan;
  readonly importSpecifier?: string;
  readonly unresolvedReason?: string;
  readonly body?: CapCallbackBodyEvidence;
}

export interface CapHandlerRegistrationObservation {
  readonly id: string;
  readonly file: string;
  readonly scopeId: string;
  readonly phase: CapHandlerPhase;
  readonly receiver: { readonly kind: CapReceiverKind; readonly text: string };
  /** Whole registration call expression. */
  readonly span: CapSourceSpan;
  /** `before` / `on` / `after` name token. */
  readonly methodNameSpan: CapSourceSpan;
  readonly event: CapSelectorObservation;
  readonly target: CapSelectorObservation;
  readonly callback: CapCallbackObservation;
  readonly conditional: boolean;
  readonly inLoop: boolean;
  readonly nestedFunction: boolean;
}

export interface CapHandlerDiagnosticObservation {
  readonly code: string;
  readonly severity: 'info' | 'warning';
  readonly file: string;
  readonly line?: number;
  readonly column?: number;
  readonly message: string;
}

export interface CapHandlerFileObservation {
  readonly file: string;
  readonly fileHash: string;
  readonly language: 'ts' | 'js';
  readonly scopes: readonly CapImplScopeObservation[];
  readonly registrations: readonly CapHandlerRegistrationObservation[];
}

export interface CapHandlerObservationLimits {
  readonly maxFiles: number;
  readonly maxFileBytes: number;
  readonly maxDirectoryDepth: number;
  readonly maxRegistrationsPerFile: number;
  readonly maxDiagnostics: number;
  readonly maxBodyItems: number;
}

export const DEFAULT_CAP_HANDLER_OBSERVATION_LIMITS: CapHandlerObservationLimits = {
  maxFiles: 2_000,
  maxFileBytes: 512_000,
  maxDirectoryDepth: 12,
  maxRegistrationsPerFile: 200,
  maxDiagnostics: 500,
  maxBodyItems: 16,
};

export interface CapHandlerObservationOptions {
  readonly projectRoot: string;
  readonly limits?: Partial<CapHandlerObservationLimits>;
}

export interface CapHandlerObservationResult {
  readonly schemaVersion: typeof CAP_HANDLER_OBSERVATION_SCHEMA_VERSION;
  readonly files: readonly CapHandlerFileObservation[];
  /** Every discovered candidate file with its content hash (for freshness). */
  readonly fileHashes: Readonly<Record<string, string>>;
  readonly diagnostics: readonly CapHandlerDiagnosticObservation[];
  readonly filesDiscovered: number;
  readonly filesParsed: number;
  readonly truncated: boolean;
  readonly limits: CapHandlerObservationLimits;
}

const EXCLUDED_DIRECTORIES = new Set([
  'node_modules',
  'gen',
  'dist',
  'build',
  'out',
  'coverage',
  '@cds-models',
  'vendor',
  'test',
  'tests',
  '__tests__',
  '__mocks__',
]);

const SOURCE_FILE = /\.(?:ts|mts|cts|js|mjs|cjs)$/;
const EXCLUDED_FILE = /\.(?:test|spec)\.[cm]?[jt]s$|\.d\.[cm]?ts$/;
const CAP_MODULE = '@sap/cds';
const SERVICE_BASES = new Set(['ApplicationService', 'Service']);
const SELECTOR_TEXT_LIMIT = 80;

/**
 * Deterministic project walk for CAP handler candidates. Skips dot-directories,
 * vendor/build/test directories, symlinks and oversized files. When `x.ts` and
 * a compiled `x.js` sit side by side, the TypeScript source wins (CAP's own
 * sibling lookup also prefers `.ts`) and the copy is reported.
 */
export function listCapHandlerFiles(
  projectRoot: string,
  limits: CapHandlerObservationLimits = DEFAULT_CAP_HANDLER_OBSERVATION_LIMITS,
): {
  readonly files: string[];
  readonly diagnostics: CapHandlerDiagnosticObservation[];
  readonly truncated: boolean;
} {
  if (!fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
    throw new AnalyzerError(`Project root does not exist or is not a directory: ${projectRoot}`);
  }
  const rootReal = fs.realpathSync(projectRoot);
  const found: string[] = [];
  const diagnostics: CapHandlerDiagnosticObservation[] = [];
  let truncated = false;

  const walk = (directory: string, depth: number): void => {
    if (truncated) return;
    if (depth > limits.maxDirectoryDepth) {
      diagnostics.push({
        code: 'CAP_HANDLER_DIRECTORY_DEPTH_LIMIT',
        severity: 'info',
        file: toPosix(path.relative(rootReal, directory)),
        message: `Directory depth limit ${limits.maxDirectoryDepth} reached`,
      });
      return;
    }
    const entries = fs
      .readdirSync(directory, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isSymbolicLink()) continue;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRECTORIES.has(entry.name)) continue;
        walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!SOURCE_FILE.test(entry.name) || EXCLUDED_FILE.test(entry.name)) continue;
      const size = fs.statSync(full).size;
      if (size > limits.maxFileBytes) {
        diagnostics.push({
          code: 'CAP_HANDLER_FILE_TOO_LARGE',
          severity: 'warning',
          file: toPosix(path.relative(rootReal, full)),
          message: `Skipped file larger than ${limits.maxFileBytes} bytes`,
        });
        continue;
      }
      if (found.length >= limits.maxFiles) {
        truncated = true;
        diagnostics.push({
          code: 'CAP_HANDLER_FILE_LIMIT',
          severity: 'warning',
          file: toPosix(path.relative(rootReal, full)),
          message: `File limit ${limits.maxFiles} reached; remaining files not analyzed`,
        });
        return;
      }
      found.push(full);
    }
  };
  walk(rootReal, 0);

  const present = new Set(found.map((f) => f));
  const files = found.filter((file) => {
    if (!/\.[cm]?js$/.test(file)) return true;
    const stem = file.replace(/\.[cm]?js$/, '');
    const tsTwin = [`${stem}.ts`, `${stem}.mts`, `${stem}.cts`].find((t) => present.has(t));
    if (!tsTwin) return true;
    diagnostics.push({
      code: 'CAP_HANDLER_DUPLICATE_COMPILED_COPY',
      severity: 'info',
      file: toPosix(path.relative(rootReal, file)),
      message: `Skipped in favour of TypeScript source ${toPosix(path.relative(rootReal, tsTwin))}`,
    });
    return false;
  });
  return { files, diagnostics, truncated };
}

/**
 * Static CAP handler registration observations for a project. Read-only.
 */
export function extractCapHandlerObservations(
  options: CapHandlerObservationOptions,
): CapHandlerObservationResult {
  const limits: CapHandlerObservationLimits = {
    ...DEFAULT_CAP_HANDLER_OBSERVATION_LIMITS,
    ...options.limits,
  };
  const rootReal = fs.realpathSync(options.projectRoot);
  const listing = listCapHandlerFiles(rootReal, limits);
  const diagnostics: CapHandlerDiagnosticObservation[] = [...listing.diagnostics];

  const project = new Project({
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowJs: true,
      checkJs: false,
      noEmit: true,
      noResolve: true,
      incremental: false,
      skipLibCheck: true,
      types: [],
    },
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: true,
    skipLoadingLibFiles: true,
  });

  const fileHashes: Record<string, string> = {};
  const candidates: { abs: string; rel: string; hash: string }[] = [];
  for (const abs of listing.files) {
    const raw = fs.readFileSync(abs);
    const rel = toPosix(path.relative(rootReal, abs));
    const hash = createHash('sha256').update(raw).digest('hex');
    fileHashes[rel] = hash;
    const text = raw.toString('utf8').replace(/^\uFEFF/, '');
    // Textual prefilter only decides whether to parse; it never establishes identity.
    if (!/\b(?:before|on|after)\s*\(/.test(text)) continue;
    project.createSourceFile(abs, text, { overwrite: true });
    candidates.push({ abs, rel, hash });
  }

  const ctx: AnalysisContext = {
    rootReal,
    project,
    limits,
    diagnostics,
    relByAbs: new Map(candidates.map((c) => [c.abs, c.rel])),
    knownFiles: new Set(listing.files),
  };

  const files: CapHandlerFileObservation[] = [];
  for (const candidate of candidates) {
    const sf = project.getSourceFile(candidate.abs);
    if (!sf) continue;
    const observed = analyzeFile(ctx, sf, candidate.rel, candidate.hash);
    if (observed.scopes.length > 0 || observed.registrations.length > 0) files.push(observed);
  }
  files.sort((a, b) => compareStrings(a.file, b.file));

  const boundedDiagnostics = diagnostics
    .slice()
    .sort(
      (a, b) =>
        compareStrings(a.file, b.file) ||
        (a.line ?? 0) - (b.line ?? 0) ||
        (a.column ?? 0) - (b.column ?? 0) ||
        compareStrings(a.code, b.code),
    )
    .slice(0, limits.maxDiagnostics);

  return {
    schemaVersion: CAP_HANDLER_OBSERVATION_SCHEMA_VERSION,
    files,
    fileHashes,
    diagnostics: boundedDiagnostics,
    filesDiscovered: listing.files.length,
    filesParsed: candidates.length,
    truncated: listing.truncated || diagnostics.length > limits.maxDiagnostics,
    limits,
  };
}

interface AnalysisContext {
  readonly rootReal: string;
  readonly project: Project;
  readonly limits: CapHandlerObservationLimits;
  readonly diagnostics: CapHandlerDiagnosticObservation[];
  readonly relByAbs: ReadonlyMap<string, string>;
  readonly knownFiles: ReadonlySet<string>;
}

interface ScopeRecord {
  readonly observation: CapImplScopeObservation;
  /** The function whose `this` / first parameter is the service. */
  readonly fn: Node;
  readonly classNode?: ClassDeclaration | ClassExpression;
  readonly paramSymbol?: ts.Symbol;
}

function analyzeFile(
  ctx: AnalysisContext,
  sf: SourceFile,
  rel: string,
  fileHash: string,
): CapHandlerFileObservation {
  const cdsBindings = collectCdsBindings(sf);
  const exportsInfo = collectExports(sf);
  const scopes = collectScopes(sf, rel, cdsBindings, exportsInfo);
  const registrations: CapHandlerRegistrationObservation[] = [];
  const claimed = new Set<Node>();

  for (const scope of scopes) {
    const calls = scope.fn.getDescendantsOfKind(SyntaxKind.CallExpression);
    for (const call of calls) {
      if (claimed.has(call)) continue;
      const receiver = verifiedReceiver(call, scope);
      if (!receiver) continue;
      claimed.add(call);
      if (registrations.length >= ctx.limits.maxRegistrationsPerFile) {
        pushDiag(ctx, rel, call, 'CAP_HANDLER_REGISTRATION_LIMIT', 'warning',
          `Registration limit ${ctx.limits.maxRegistrationsPerFile} reached in file`);
        break;
      }
      const registration = buildRegistration(ctx, sf, rel, scope, call, receiver);
      if (registration) registrations.push(registration);
    }
  }

  const fileMentionsCap =
    scopes.length > 0 || cdsBindings.cdsSymbols.size > 0 || cdsBindings.baseSymbols.size > 0;
  if (fileMentionsCap) {
    for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      if (claimed.has(call)) continue;
      const phase = registrationPhase(call);
      if (!phase) continue;
      const callee = call.getExpression();
      if (!Node.isPropertyAccessExpression(callee)) continue;
      const receiverText = callee.getExpression().getText();
      if (!/^(?:this|[A-Za-z_$][\w$]*)$/.test(receiverText)) continue;
      pushDiag(ctx, rel, call, 'CAP_HANDLER_RECEIVER_UNVERIFIED', 'info',
        `${truncate(receiverText)}.${phase}(...) is not on a verified CAP service receiver`);
    }
  }

  registrations.sort(
    (a, b) => a.span.startLine - b.span.startLine || a.span.startColumn - b.span.startColumn,
  );
  return {
    file: rel,
    fileHash,
    language: /\.[cm]?ts$/.test(rel) ? 'ts' : 'js',
    scopes: scopes.map((s) => s.observation),
    registrations,
  };
}

interface CdsBindings {
  /** Symbols bound to the `@sap/cds` module (require/import). */
  readonly cdsSymbols: Set<ts.Symbol>;
  /** Symbols bound to `ApplicationService` / `Service` from `@sap/cds`. */
  readonly baseSymbols: Map<ts.Symbol, string>;
}

function collectCdsBindings(sf: SourceFile): CdsBindings {
  const cdsSymbols = new Set<ts.Symbol>();
  const baseSymbols = new Map<ts.Symbol, string>();

  for (const decl of sf.getImportDeclarations()) {
    if (decl.getModuleSpecifierValue() !== CAP_MODULE) continue;
    const def = decl.getDefaultImport();
    const defSym = def?.getSymbol()?.compilerSymbol;
    if (defSym) cdsSymbols.add(defSym);
    const ns = decl.getNamespaceImport();
    const nsSym = ns?.getSymbol()?.compilerSymbol;
    if (nsSym) cdsSymbols.add(nsSym);
    for (const named of decl.getNamedImports()) {
      const imported = named.getName();
      if (!SERVICE_BASES.has(imported)) continue;
      const local = named.getAliasNode() ?? named.getNameNode();
      const sym = local.getSymbol()?.compilerSymbol;
      if (sym) baseSymbols.set(sym, `cds.${imported}`);
    }
  }

  for (const decl of sf.getDescendantsOfKind(SyntaxKind.VariableDeclaration)) {
    const init = decl.getInitializer();
    if (!init) continue;
    const fromCds = isRequireOfCds(init) || isCdsIdentifier(init, cdsSymbols);
    if (!fromCds) continue;
    const nameNode = decl.getNameNode();
    if (Node.isIdentifier(nameNode)) {
      if (isRequireOfCds(init)) {
        const sym = nameNode.getSymbol()?.compilerSymbol;
        if (sym) cdsSymbols.add(sym);
      }
      continue;
    }
    if (Node.isObjectBindingPattern(nameNode)) {
      for (const element of nameNode.getElements()) {
        const prop = element.getPropertyNameNode()?.getText() ?? element.getName();
        if (!SERVICE_BASES.has(prop)) continue;
        const sym = element.getNameNode().getSymbol()?.compilerSymbol;
        if (sym) baseSymbols.set(sym, `cds.${prop}`);
      }
    }
  }
  return { cdsSymbols, baseSymbols };
}

function isRequireOfCds(node: Node): boolean {
  let target: Node = node;
  if (Node.isAwaitExpression(target)) target = target.getExpression();
  if (!Node.isCallExpression(target)) return false;
  const callee = target.getExpression();
  if (!Node.isIdentifier(callee) || callee.getText() !== 'require') return false;
  const [arg] = target.getArguments();
  return !!arg && Node.isStringLiteral(arg) && arg.getLiteralValue() === CAP_MODULE;
}

function isCdsIdentifier(node: Node, cdsSymbols: ReadonlySet<ts.Symbol>): boolean {
  if (!Node.isIdentifier(node)) return false;
  const sym = node.getSymbol()?.compilerSymbol;
  if (sym && cdsSymbols.has(sym)) return true;
  return node.getText() === 'cds' && isUnboundIdentifier(node);
}

function isUnboundIdentifier(node: Node): boolean {
  const sym = node.getSymbol();
  return !sym || sym.getDeclarations().length === 0;
}

/** `cds` reference evidence for property access like `cds.ApplicationService`. */
function cdsEvidence(
  node: Node,
  cdsSymbols: ReadonlySet<ts.Symbol>,
): CapBaseClassEvidence | undefined {
  if (!Node.isIdentifier(node)) return undefined;
  const sym = node.getSymbol();
  const compiler = sym?.compilerSymbol;
  if (compiler && cdsSymbols.has(compiler)) {
    const decl = sym?.getDeclarations()[0];
    return decl && decl.getFirstAncestorByKind(SyntaxKind.ImportDeclaration)
      ? 'import-binding'
      : 'require-binding';
  }
  if (node.getText() === 'cds' && isUnboundIdentifier(node)) return 'global-cds';
  return undefined;
}

interface ExportsInfo {
  /** Node exported as module default (module.exports = X / export default X). */
  readonly defaultNodes: { node: Node; form: CapScopeExportForm }[];
  /** Keyed exports `module.exports = { Key: X }`. */
  readonly keyed: { key: string; node: Node }[];
}

function collectExports(sf: SourceFile): ExportsInfo {
  const defaultNodes: { node: Node; form: CapScopeExportForm }[] = [];
  const keyed: { key: string; node: Node }[] = [];
  for (const stmt of sf.getStatements()) {
    if (Node.isExportAssignment(stmt) && !stmt.isExportEquals()) {
      defaultNodes.push({ node: stmt.getExpression(), form: 'export-default' });
      continue;
    }
    if (Node.isExportAssignment(stmt) && stmt.isExportEquals()) {
      defaultNodes.push({ node: stmt.getExpression(), form: 'module-exports' });
      continue;
    }
    if ((Node.isClassDeclaration(stmt) || Node.isFunctionDeclaration(stmt)) && stmt.isDefaultExport()) {
      defaultNodes.push({ node: stmt, form: 'export-default' });
      continue;
    }
    if ((Node.isClassDeclaration(stmt) || Node.isFunctionDeclaration(stmt)) && stmt.isExported()) {
      const name = stmt.getName();
      if (name) keyed.push({ key: name, node: stmt });
      continue;
    }
    if (Node.isVariableStatement(stmt) && stmt.isExported()) {
      for (const decl of stmt.getDeclarations()) {
        const init = decl.getInitializer();
        if (init) keyed.push({ key: decl.getName(), node: init });
      }
      continue;
    }
    if (!Node.isExpressionStatement(stmt)) continue;
    const expr = stmt.getExpression();
    if (!Node.isBinaryExpression(expr)) continue;
    if (expr.getOperatorToken().getKind() !== SyntaxKind.EqualsToken) continue;
    const left = expr.getLeft().getText().replace(/\s+/g, '');
    const keyedAssignment = /^(?:module\.)?exports\.([A-Za-z_$][\w$]*)$/.exec(left);
    if (keyedAssignment?.[1]) {
      keyed.push({ key: keyedAssignment[1], node: expr.getRight() });
      continue;
    }
    if (left !== 'module.exports') continue;
    const right = expr.getRight();
    if (Node.isObjectLiteralExpression(right)) {
      for (const prop of right.getProperties()) {
        if (Node.isPropertyAssignment(prop)) {
          const key = propertyKey(prop.getNameNode());
          const value = prop.getInitializer();
          if (key && value) keyed.push({ key, node: value });
        } else if (Node.isShorthandPropertyAssignment(prop)) {
          keyed.push({ key: prop.getName(), node: prop.getNameNode() });
        }
      }
      continue;
    }
    defaultNodes.push({ node: right, form: 'module-exports' });
  }
  return { defaultNodes, keyed };
}

function propertyKey(node: Node): string | undefined {
  if (Node.isIdentifier(node)) return node.getText();
  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) {
    return node.getLiteralValue();
  }
  return undefined;
}

function collectScopes(
  sf: SourceFile,
  rel: string,
  cds: CdsBindings,
  exportsInfo: ExportsInfo,
): ScopeRecord[] {
  const records: ScopeRecord[] = [];
  const seen = new Set<Node>();

  const exportFormFor = (node: Node): { form: CapScopeExportForm; key?: string } => {
    for (const entry of exportsInfo.defaultNodes) {
      if (resolvesTo(entry.node, node)) return { form: entry.form };
    }
    for (const entry of exportsInfo.keyed) {
      if (resolvesTo(entry.node, node)) return { form: 'export-object-key', key: entry.key };
    }
    return { form: 'not-exported' };
  };

  const classes = [
    ...sf.getDescendantsOfKind(SyntaxKind.ClassDeclaration),
    ...sf.getDescendantsOfKind(SyntaxKind.ClassExpression),
  ].sort((a, b) => a.getStart() - b.getStart());
  for (const cls of classes) {
    const base = serviceBaseOf(cls, cds, 0);
    if (!base) continue;
    const init = cls.getMethod('init');
    if (!init || seen.has(cls)) continue;
    seen.add(cls);
    const exported = exportFormFor(cls);
    records.push({
      observation: {
        id: `${rel}#class@${lineOf(cls)}:${columnOf(cls)}`,
        kind: 'service-class',
        exportForm: exported.form,
        ...(exported.key !== undefined ? { exportKey: exported.key } : {}),
        ...(cls.getName() ? { name: cls.getName() } : {}),
        baseClass: base.name,
        baseClassEvidence: base.evidence,
        serviceImplWrapper: false,
        span: spanOf(cls),
      },
      fn: init,
      classNode: cls,
    });
  }

  const exportedFns: { node: Node; form: CapScopeExportForm; key?: string }[] = [];
  for (const entry of exportsInfo.defaultNodes) exportedFns.push({ node: entry.node, form: entry.form });
  for (const entry of exportsInfo.keyed) {
    exportedFns.push({ node: entry.node, form: 'export-object-key', key: entry.key });
  }
  for (const entry of exportedFns) {
    const unwrapped = unwrapServiceImpl(entry.node, cds);
    const fn = resolveFunctionNode(unwrapped.node);
    if (!fn || seen.has(fn)) continue;
    seen.add(fn);
    const params = getParameters(fn);
    const first = params[0];
    const paramSymbol =
      first && Node.isIdentifier(first.getNameNode())
        ? first.getNameNode().getSymbol()?.compilerSymbol
        : undefined;
    const name = functionName(fn);
    records.push({
      observation: {
        id: `${rel}#function@${lineOf(fn)}:${columnOf(fn)}`,
        kind: 'impl-function',
        exportForm: entry.form,
        ...(entry.key !== undefined ? { exportKey: entry.key } : {}),
        ...(name ? { name } : {}),
        serviceImplWrapper: unwrapped.wrapped,
        span: spanOf(fn),
      },
      fn,
      ...(paramSymbol ? { paramSymbol } : {}),
    });
  }
  return records;
}

function resolvesTo(exportNode: Node, target: Node): boolean {
  if (exportNode === target) return true;
  if (Node.isParenthesizedExpression(exportNode)) return resolvesTo(exportNode.getExpression(), target);
  if (Node.isIdentifier(exportNode)) {
    const decls = exportNode.getSymbol()?.getDeclarations() ?? [];
    return decls.some((d) => {
      if (d === target) return true;
      if (Node.isVariableDeclaration(d)) {
        const init = d.getInitializer();
        return !!init && resolvesTo(init, target);
      }
      return false;
    });
  }
  return false;
}

function serviceBaseOf(
  cls: ClassDeclaration | ClassExpression,
  cds: CdsBindings,
  depth: number,
): { name: string; evidence: CapBaseClassEvidence } | undefined {
  if (depth > 3) return undefined;
  const heritage = cls.getExtends();
  if (!heritage) return undefined;
  const expr = heritage.getExpression();
  if (Node.isPropertyAccessExpression(expr)) {
    const member = expr.getName();
    if (!SERVICE_BASES.has(member)) return undefined;
    const evidence = cdsEvidence(expr.getExpression(), cds.cdsSymbols);
    return evidence ? { name: `cds.${member}`, evidence } : undefined;
  }
  if (Node.isIdentifier(expr)) {
    const sym = expr.getSymbol();
    const compiler = sym?.compilerSymbol;
    if (compiler && cds.baseSymbols.has(compiler)) {
      const decl = sym?.getDeclarations()[0];
      return {
        name: cds.baseSymbols.get(compiler) ?? 'cds.ApplicationService',
        evidence:
          decl && decl.getFirstAncestorByKind(SyntaxKind.ImportDeclaration)
            ? 'import-binding'
            : 'require-binding',
      };
    }
    for (const decl of sym?.getDeclarations() ?? []) {
      if (Node.isClassDeclaration(decl) && decl.getSourceFile() === cls.getSourceFile()) {
        const parent = serviceBaseOf(decl, cds, depth + 1);
        if (parent) return { name: decl.getName() ?? parent.name, evidence: 'local-subclass' };
      }
    }
  }
  return undefined;
}

function unwrapServiceImpl(node: Node, cds: CdsBindings): { node: Node; wrapped: boolean } {
  let current = node;
  while (Node.isParenthesizedExpression(current)) current = current.getExpression();
  if (Node.isCallExpression(current)) {
    const callee = current.getExpression();
    if (
      Node.isPropertyAccessExpression(callee) &&
      callee.getName() === 'impl' &&
      Node.isPropertyAccessExpression(callee.getExpression())
    ) {
      const service = callee.getExpression() as Node;
      if (
        Node.isPropertyAccessExpression(service) &&
        service.getName() === 'service' &&
        cdsEvidence(service.getExpression(), cds.cdsSymbols)
      ) {
        const [arg] = current.getArguments();
        if (arg) return { node: arg, wrapped: true };
      }
    }
  }
  return { node: current, wrapped: false };
}

function resolveFunctionNode(node: Node): Node | undefined {
  let current = node;
  while (Node.isParenthesizedExpression(current)) current = current.getExpression();
  if (
    Node.isFunctionExpression(current) ||
    Node.isArrowFunction(current) ||
    Node.isFunctionDeclaration(current)
  ) {
    return current;
  }
  if (Node.isIdentifier(current)) {
    for (const decl of current.getSymbol()?.getDeclarations() ?? []) {
      if (decl.getSourceFile() !== current.getSourceFile()) continue;
      if (Node.isFunctionDeclaration(decl)) return decl;
      if (Node.isVariableDeclaration(decl)) {
        const init = decl.getInitializer();
        if (init && (Node.isFunctionExpression(init) || Node.isArrowFunction(init))) return init;
      }
    }
  }
  return undefined;
}

function getParameters(fn: Node): readonly ParameterDeclaration[] {
  if (
    Node.isFunctionExpression(fn) ||
    Node.isArrowFunction(fn) ||
    Node.isFunctionDeclaration(fn) ||
    Node.isMethodDeclaration(fn)
  ) {
    return fn.getParameters();
  }
  return [];
}

function functionName(fn: Node): string | undefined {
  if (Node.isFunctionDeclaration(fn) || Node.isFunctionExpression(fn)) return fn.getName();
  const parent = fn.getParent();
  if (parent && Node.isVariableDeclaration(parent)) return parent.getName();
  return undefined;
}

function registrationPhase(call: CallExpression): CapHandlerPhase | undefined {
  const callee = call.getExpression();
  if (!Node.isPropertyAccessExpression(callee)) return undefined;
  const name = callee.getName();
  return (CAP_HANDLER_PHASES as readonly string[]).includes(name)
    ? (name as CapHandlerPhase)
    : undefined;
}

/** Nearest enclosing function that rebinds `this` (arrow functions do not). */
function thisOwner(node: Node): Node | undefined {
  let current = node.getParent();
  while (current) {
    if (
      Node.isFunctionDeclaration(current) ||
      Node.isFunctionExpression(current) ||
      Node.isMethodDeclaration(current) ||
      Node.isConstructorDeclaration(current) ||
      Node.isGetAccessorDeclaration(current) ||
      Node.isSetAccessorDeclaration(current) ||
      Node.isClassDeclaration(current) ||
      Node.isClassExpression(current) ||
      Node.isSourceFile(current)
    ) {
      return current;
    }
    current = current.getParent();
  }
  return undefined;
}

function isReceiverExpression(
  expr: Node,
  scope: ScopeRecord,
  depth = 0,
): { kind: CapReceiverKind; text: string } | undefined {
  if (depth > 3) return undefined;
  if (expr.getKind() === SyntaxKind.ThisKeyword) {
    const owner = thisOwner(expr);
    if (owner !== scope.fn) return undefined;
    if (scope.observation.kind === 'service-class') return { kind: 'this-class-init', text: 'this' };
    if (Node.isArrowFunction(scope.fn)) return undefined;
    return { kind: 'this-impl-function', text: 'this' };
  }
  if (Node.isIdentifier(expr)) {
    const sym = expr.getSymbol();
    const compiler = sym?.compilerSymbol;
    if (compiler && scope.paramSymbol && compiler === scope.paramSymbol) {
      return { kind: 'impl-parameter', text: expr.getText() };
    }
    for (const decl of sym?.getDeclarations() ?? []) {
      if (!Node.isVariableDeclaration(decl)) continue;
      const list = decl.getParent();
      if (!Node.isVariableDeclarationList(list)) continue;
      if (list.getDeclarationKind() !== 'const') continue;
      if (!isWithin(decl, scope.fn)) continue;
      const init = decl.getInitializer();
      if (!init) continue;
      if (isReceiverExpression(init, scope, depth + 1)) return { kind: 'alias', text: expr.getText() };
    }
  }
  return undefined;
}

function verifiedReceiver(
  call: CallExpression,
  scope: ScopeRecord,
): { kind: CapReceiverKind; text: string } | undefined {
  if (!registrationPhase(call)) return undefined;
  const callee = call.getExpression();
  if (!Node.isPropertyAccessExpression(callee)) return undefined;
  const target = callee.getExpression();
  if (Node.isCallExpression(target)) {
    const inner = verifiedReceiver(target, scope);
    return inner ? { kind: 'chained', text: inner.text } : undefined;
  }
  return isReceiverExpression(target, scope);
}

function isWithin(node: Node, container: Node): boolean {
  let current: Node | undefined = node;
  while (current) {
    if (current === container) return true;
    current = current.getParent();
  }
  return false;
}

function buildRegistration(
  ctx: AnalysisContext,
  sf: SourceFile,
  rel: string,
  scope: ScopeRecord,
  call: CallExpression,
  receiver: { kind: CapReceiverKind; text: string },
): CapHandlerRegistrationObservation | undefined {
  const phase = registrationPhase(call);
  const callee = call.getExpression();
  if (!phase || !Node.isPropertyAccessExpression(callee)) return undefined;
  const args = call.getArguments();
  if (args.length < 2 || args.length > 3) {
    pushDiag(ctx, rel, call, 'CAP_HANDLER_UNSUPPORTED_ARITY', 'warning',
      `${phase}(...) with ${args.length} argument(s) is not a supported registration form`);
    return undefined;
  }
  const eventArg = args[0] as Expression;
  const targetArg = args.length === 3 ? (args[1] as Expression) : undefined;
  const handlerArg = args[args.length - 1] as Expression;

  const event = selector(eventArg, scope, 'event');
  const target = targetArg
    ? selector(targetArg, scope, 'target')
    : { form: 'absent' as const, values: [], text: '' };
  const callback = resolveCallback(ctx, sf, scope, handlerArg, phase);
  const flags = controlFlags(call, scope.fn);
  const nameNode = callee.getNameNode();
  const span = spanOf(call);

  return {
    id: `${rel}#${span.startLine}:${span.startColumn}#${phase}`,
    file: rel,
    scopeId: scope.observation.id,
    phase,
    receiver,
    span,
    methodNameSpan: spanOf(nameNode),
    event,
    target,
    callback,
    ...flags,
  };
}

function controlFlags(
  call: Node,
  scopeFn: Node,
): { conditional: boolean; inLoop: boolean; nestedFunction: boolean } {
  let conditional = false;
  let inLoop = false;
  let nestedFunction = false;
  let current = call.getParent();
  while (current && current !== scopeFn) {
    switch (current.getKind()) {
      case SyntaxKind.IfStatement:
      case SyntaxKind.ConditionalExpression:
      case SyntaxKind.SwitchStatement:
      case SyntaxKind.CaseClause:
      case SyntaxKind.CatchClause:
        conditional = true;
        break;
      case SyntaxKind.BinaryExpression: {
        const op = (current as BinaryExpression).getOperatorToken().getKind();
        if (
          op === SyntaxKind.AmpersandAmpersandToken ||
          op === SyntaxKind.BarBarToken ||
          op === SyntaxKind.QuestionQuestionToken
        ) {
          conditional = true;
        }
        break;
      }
      case SyntaxKind.ForStatement:
      case SyntaxKind.ForOfStatement:
      case SyntaxKind.ForInStatement:
      case SyntaxKind.WhileStatement:
      case SyntaxKind.DoStatement:
        inLoop = true;
        break;
      case SyntaxKind.ArrowFunction:
      case SyntaxKind.FunctionExpression:
      case SyntaxKind.FunctionDeclaration:
        nestedFunction = true;
        break;
      default:
        break;
    }
    current = current.getParent();
  }
  return { conditional, inLoop, nestedFunction };
}

function literalValue(node: Node): string | undefined {
  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) {
    return node.getLiteralValue();
  }
  return undefined;
}

function selector(
  arg: Expression,
  scope: ScopeRecord,
  role: 'event' | 'target',
  depth = 0,
): CapSelectorObservation {
  const text = truncate(arg.getText());
  let node: Node = arg;
  while (Node.isParenthesizedExpression(node) || Node.isAsExpression(node)) {
    node = node.getExpression();
  }
  const literal = literalValue(node);
  if (literal !== undefined) {
    return literal === '*'
      ? { form: 'wildcard', values: ['*'], text }
      : { form: 'literal', values: [literal], text };
  }
  if (Node.isArrayLiteralExpression(node)) {
    const values: string[] = [];
    for (const element of node.getElements()) {
      const value = literalValue(element);
      if (value === undefined) {
        return {
          form: 'dynamic',
          values,
          text,
          unresolvedReason: 'array element is not a string literal',
        };
      }
      values.push(value);
    }
    return { form: values.includes('*') ? 'wildcard' : 'list', values, text };
  }
  const member = memberSelector(node, scope);
  if (member) return { ...member, text };
  if (Node.isIdentifier(node) && depth < 2) {
    for (const decl of node.getSymbol()?.getDeclarations() ?? []) {
      if (Node.isVariableDeclaration(decl)) {
        const list = decl.getParent();
        const init = decl.getInitializer();
        if (
          init &&
          Node.isVariableDeclarationList(list) &&
          list.getDeclarationKind() === 'const' &&
          decl.getSourceFile() === node.getSourceFile()
        ) {
          const inner = selector(init as Expression, scope, role, depth + 1);
          if (inner.form === 'literal' || inner.form === 'list' || inner.form === 'wildcard') {
            return { form: 'const-alias', values: inner.values, text };
          }
          if (inner.form !== 'dynamic') return { ...inner, text };
        }
      }
      if (Node.isBindingElement(decl)) {
        const fromBinding = bindingSelector(decl, scope);
        if (fromBinding) return { ...fromBinding, text };
      }
    }
  }
  return {
    form: 'dynamic',
    values: [],
    text,
    unresolvedReason: `${role} expression is not statically resolvable`,
  };
}

type MemberSource =
  | { kind: 'entities-member' | 'actions-member' | 'events-member' }
  | { kind: 'cds-entities-member'; namespace: string };

/** Classifies `<receiver>.entities`, `<receiver>.actions`, `cds.entities('<ns>')`. */
function memberSource(node: Node, scope: ScopeRecord): MemberSource | undefined {
  let current = node;
  while (Node.isParenthesizedExpression(current)) current = current.getExpression();
  if (Node.isPropertyAccessExpression(current)) {
    const name = current.getName();
    if (name === 'entities' || name === 'actions' || name === 'events') {
      if (isReceiverExpression(current.getExpression(), scope)) {
        return { kind: `${name}-member` as 'entities-member' };
      }
    }
    return undefined;
  }
  if (Node.isCallExpression(current)) {
    const callee = current.getExpression();
    if (
      Node.isPropertyAccessExpression(callee) &&
      callee.getName() === 'entities' &&
      Node.isIdentifier(callee.getExpression()) &&
      callee.getExpression().getText() === 'cds'
    ) {
      const [arg] = current.getArguments();
      const ns = arg ? literalValue(arg) : undefined;
      if (ns !== undefined) return { kind: 'cds-entities-member', namespace: ns };
    }
  }
  return undefined;
}

function memberSelector(
  node: Node,
  scope: ScopeRecord,
): Omit<CapSelectorObservation, 'text'> | undefined {
  let objectNode: Node | undefined;
  let member: string | undefined;
  if (Node.isPropertyAccessExpression(node)) {
    objectNode = node.getExpression();
    member = node.getName();
  } else if (Node.isElementAccessExpression(node)) {
    const arg = node.getArgumentExpression();
    member = arg ? literalValue(arg) : undefined;
    objectNode = node.getExpression();
  }
  if (!objectNode || member === undefined) return undefined;
  const source = memberSource(objectNode, scope);
  if (!source) return undefined;
  return source.kind === 'cds-entities-member'
    ? { form: 'cds-entities-member', values: [member], namespace: source.namespace }
    : { form: source.kind, values: [member] };
}

function bindingSelector(
  element: BindingElement,
  scope: ScopeRecord,
): Omit<CapSelectorObservation, 'text'> | undefined {
  const pattern = element.getParent();
  if (!Node.isObjectBindingPattern(pattern)) return undefined;
  const decl = pattern.getParent();
  if (!Node.isVariableDeclaration(decl)) return undefined;
  const init = decl.getInitializer();
  if (!init) return undefined;
  const source = memberSource(init, scope);
  if (!source) return undefined;
  const member = element.getPropertyNameNode()?.getText() ?? element.getName();
  return source.kind === 'cds-entities-member'
    ? { form: 'cds-entities-member', values: [member], namespace: source.namespace }
    : { form: source.kind, values: [member] };
}

function resolveCallback(
  ctx: AnalysisContext,
  sf: SourceFile,
  scope: ScopeRecord,
  arg: Expression,
  phase: CapHandlerPhase,
): CapCallbackObservation {
  let node: Node = arg;
  while (Node.isParenthesizedExpression(node) || Node.isAsExpression(node)) {
    node = node.getExpression();
  }
  // `this.handler.bind(this)` → `this.handler`
  if (Node.isCallExpression(node)) {
    const callee = node.getExpression();
    if (Node.isPropertyAccessExpression(callee) && callee.getName() === 'bind') {
      node = callee.getExpression();
    }
  }
  const relOf = (n: Node): string | undefined => ctx.relByAbs.get(n.getSourceFile().getFilePath());

  if (Node.isArrowFunction(node) || Node.isFunctionExpression(node)) {
    const name = Node.isFunctionExpression(node) ? node.getName() : undefined;
    return {
      form: Node.isArrowFunction(node) ? 'inline-arrow' : 'inline-function',
      ...(name ? { name } : {}),
      file: relOf(node) ?? '',
      span: spanOf(node),
      body: bodyEvidence(ctx, node, phase, scope),
    };
  }

  if (Node.isIdentifier(node)) {
    const name = node.getText();
    for (const decl of node.getSymbol()?.getDeclarations() ?? []) {
      if (Node.isFunctionDeclaration(decl)) {
        return {
          form: 'local-function',
          name,
          file: relOf(decl) ?? '',
          span: spanOf(decl),
          body: bodyEvidence(ctx, decl, phase, scope),
        };
      }
      if (Node.isVariableDeclaration(decl)) {
        const init = decl.getInitializer();
        if (init && (Node.isArrowFunction(init) || Node.isFunctionExpression(init))) {
          return {
            form: 'local-variable',
            name,
            file: relOf(decl) ?? '',
            span: spanOf(init),
            body: bodyEvidence(ctx, init, phase, scope),
          };
        }
        const required = requireSpecifier(init);
        if (required) return importedCallback(ctx, sf, required, 'default', name, phase, scope);
        const fromBinding = requireBindingSpecifier(decl);
        if (fromBinding) {
          return importedCallback(ctx, sf, fromBinding.specifier, fromBinding.member, name, phase, scope);
        }
      }
      if (Node.isBindingElement(decl)) {
        const outer = decl.getFirstAncestorByKind(SyntaxKind.VariableDeclaration);
        const specifier = outer ? requireSpecifier(outer.getInitializer()) : undefined;
        if (specifier) {
          const member = decl.getPropertyNameNode()?.getText() ?? decl.getName();
          return importedCallback(ctx, sf, specifier, member, name, phase, scope);
        }
      }
      if (Node.isImportSpecifier(decl)) {
        const specifier = decl.getImportDeclaration().getModuleSpecifierValue();
        return importedCallback(ctx, sf, specifier, decl.getName(), name, phase, scope);
      }
      if (Node.isImportClause(decl)) {
        const specifier = decl
          .getFirstAncestorByKindOrThrow(SyntaxKind.ImportDeclaration)
          .getModuleSpecifierValue();
        return importedCallback(ctx, sf, specifier, 'default', name, phase, scope);
      }
    }
    return { form: 'unresolved', name, unresolvedReason: 'callback identifier has no supported declaration' };
  }

  if (Node.isPropertyAccessExpression(node)) {
    const objectNode = node.getExpression();
    const member = node.getName();
    if (objectNode.getKind() === SyntaxKind.ThisKeyword && scope.classNode) {
      const method = scope.classNode.getMethod(member);
      if (method && thisOwner(objectNode) === scope.fn) {
        return {
          form: 'class-method',
          name: member,
          file: relOf(method) ?? '',
          span: spanOf(method),
          body: bodyEvidence(ctx, method, phase, scope),
        };
      }
    }
    if (Node.isIdentifier(objectNode)) {
      for (const decl of objectNode.getSymbol()?.getDeclarations() ?? []) {
        if (Node.isVariableDeclaration(decl)) {
          const specifier = requireSpecifier(decl.getInitializer());
          if (specifier) return importedCallback(ctx, sf, specifier, member, member, phase, scope);
        }
        if (Node.isNamespaceImport(decl)) {
          const specifier = decl
            .getFirstAncestorByKindOrThrow(SyntaxKind.ImportDeclaration)
            .getModuleSpecifierValue();
          return importedCallback(ctx, sf, specifier, member, member, phase, scope);
        }
      }
    }
    return {
      form: 'unresolved',
      name: member,
      unresolvedReason: 'callback member expression is not statically resolvable',
    };
  }

  return { form: 'unresolved', unresolvedReason: 'callback expression form is not supported' };
}

function requireSpecifier(init: Node | undefined): string | undefined {
  if (!init) return undefined;
  let node: Node = init;
  if (Node.isAwaitExpression(node)) node = node.getExpression();
  if (!Node.isCallExpression(node)) return undefined;
  const callee = node.getExpression();
  if (!Node.isIdentifier(callee) || callee.getText() !== 'require') return undefined;
  const [arg] = node.getArguments();
  return arg ? literalValue(arg) : undefined;
}

/** `const fn = require('./x').member` */
function requireBindingSpecifier(
  decl: VariableDeclaration,
): { specifier: string; member: string } | undefined {
  const init = decl.getInitializer();
  if (!init || !Node.isPropertyAccessExpression(init)) return undefined;
  const specifier = requireSpecifier(init.getExpression());
  return specifier ? { specifier, member: init.getName() } : undefined;
}

function importedCallback(
  ctx: AnalysisContext,
  sf: SourceFile,
  specifier: string,
  member: string,
  name: string,
  phase: CapHandlerPhase,
  scope: ScopeRecord,
): CapCallbackObservation {
  const base = { form: 'imported' as const, name, importSpecifier: specifier };
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
    return { ...base, unresolvedReason: 'non-relative module specifier is not followed' };
  }
  const targetAbs = resolveRelativeModule(ctx, sf.getFilePath(), specifier);
  if (!targetAbs) return { ...base, unresolvedReason: 'module not found among analyzed project files' };
  const rel = toPosix(path.relative(ctx.rootReal, targetAbs));
  let target = ctx.project.getSourceFile(targetAbs);
  if (!target) {
    const raw = fs.readFileSync(targetAbs);
    target = ctx.project.createSourceFile(
      targetAbs,
      raw.toString('utf8').replace(/^\uFEFF/, ''),
      { overwrite: true },
    );
  }
  const fn = findExportedFunction(target, member);
  if (!fn) {
    return { ...base, file: rel, unresolvedReason: `export '${member}' not found as a function` };
  }
  return { ...base, file: rel, span: spanOf(fn), body: bodyEvidence(ctx, fn, phase, scope) };
}

function resolveRelativeModule(
  ctx: AnalysisContext,
  fromFile: string,
  specifier: string,
): string | undefined {
  const base = path.resolve(path.dirname(fromFile), specifier);
  const stem = base.replace(/\.[cm]?js$/, '');
  const candidates = [
    base,
    `${stem}.ts`,
    `${stem}.mts`,
    `${stem}.cts`,
    `${stem}.js`,
    `${stem}.mjs`,
    `${stem}.cjs`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (!ctx.knownFiles.has(candidate)) continue;
    const relative = path.relative(ctx.rootReal, candidate);
    if (relative.startsWith('..') || path.isAbsolute(relative)) continue;
    return candidate;
  }
  return undefined;
}

function findExportedFunction(sf: SourceFile, member: string): Node | undefined {
  const fromDecl = (node: Node | undefined): Node | undefined =>
    node ? resolveFunctionNode(node) : undefined;

  if (member === 'default') {
    for (const stmt of sf.getStatements()) {
      if (Node.isFunctionDeclaration(stmt) && stmt.isDefaultExport()) return stmt;
      if (Node.isExportAssignment(stmt)) return fromDecl(stmt.getExpression());
    }
  }
  for (const stmt of sf.getStatements()) {
    if (Node.isFunctionDeclaration(stmt) && stmt.isExported() && stmt.getName() === member) {
      return stmt;
    }
    if (Node.isVariableStatement(stmt) && stmt.isExported()) {
      for (const decl of stmt.getDeclarations()) {
        if (decl.getName() === member) return fromDecl(decl.getInitializer());
      }
    }
    if (Node.isExportDeclaration(stmt) && !stmt.getModuleSpecifier()) {
      for (const spec of stmt.getNamedExports()) {
        const exported = spec.getAliasNode()?.getText() ?? spec.getName();
        if (exported === member) return fromDecl(spec.getNameNode());
      }
    }
    if (!Node.isExpressionStatement(stmt)) continue;
    const expr = stmt.getExpression();
    if (!Node.isBinaryExpression(expr)) continue;
    if (expr.getOperatorToken().getKind() !== SyntaxKind.EqualsToken) continue;
    const left = expr.getLeft().getText().replace(/\s+/g, '');
    const right = expr.getRight();
    if (left === `module.exports.${member}` || left === `exports.${member}`) return fromDecl(right);
    if (left === 'module.exports') {
      if (member === 'default') return fromDecl(right);
      if (Node.isObjectLiteralExpression(right)) {
        for (const prop of right.getProperties()) {
          if (Node.isPropertyAssignment(prop) && propertyKey(prop.getNameNode()) === member) {
            return fromDecl(prop.getInitializer());
          }
          if (Node.isShorthandPropertyAssignment(prop) && prop.getName() === member) {
            return fromDecl(prop.getNameNode());
          }
          if (Node.isMethodDeclaration(prop) && prop.getName() === member) return prop;
        }
      }
    }
  }
  return undefined;
}

function bodyEvidence(
  ctx: AnalysisContext,
  fn: Node,
  phase: CapHandlerPhase,
  scope: ScopeRecord,
): CapCallbackBodyEvidence {
  const params = getParameters(fn);
  const reqParam = phase === 'after' ? params[1] : params[0];
  const reqNameNode = reqParam?.getNameNode();
  const requestParameter = reqNameNode && Node.isIdentifier(reqNameNode) ? reqNameNode.getText() : undefined;
  const reqSymbol = reqNameNode && Node.isIdentifier(reqNameNode) ? reqNameNode.getSymbol()?.compilerSymbol : undefined;
  const dataFields = new Set<string>();
  const members = new Set<string>();
  const entityRefs = new Set<string>();
  const max = ctx.limits.maxBodyItems;

  if (reqSymbol) {
    for (const id of fn.getDescendantsOfKind(SyntaxKind.Identifier)) {
      if (id.getSymbol()?.compilerSymbol !== reqSymbol || id === reqNameNode) continue;
      const parent = id.getParent();
      if (!Node.isPropertyAccessExpression(parent) || parent.getExpression() !== id) continue;
      const member = parent.getName();
      if (members.size < max) members.add(member);
      if (member !== 'data') continue;
      const grand = parent.getParent();
      if (Node.isPropertyAccessExpression(grand) && grand.getExpression() === parent) {
        if (dataFields.size < max) dataFields.add(grand.getName());
      } else if (Node.isVariableDeclaration(grand) && grand.getInitializer() === parent) {
        const pattern = grand.getNameNode();
        if (Node.isObjectBindingPattern(pattern)) {
          for (const element of pattern.getElements()) {
            const name = element.getPropertyNameNode()?.getText() ?? element.getName();
            if (dataFields.size < max) dataFields.add(name);
          }
        }
      }
    }
  }

  for (const id of fn.getDescendantsOfKind(SyntaxKind.Identifier)) {
    if (entityRefs.size >= max) break;
    for (const decl of id.getSymbol()?.getDeclarations() ?? []) {
      if (!Node.isBindingElement(decl)) continue;
      const selected = bindingSelector(decl, scope);
      if (selected && (selected.form === 'entities-member' || selected.form === 'cds-entities-member')) {
        const qualified =
          selected.form === 'cds-entities-member' && selected.namespace
            ? `${selected.namespace}.${selected.values[0]}`
            : selected.values[0] ?? '';
        if (qualified) entityRefs.add(qualified);
      }
    }
  }

  return {
    ...(requestParameter ? { requestParameter } : {}),
    reqDataFields: [...dataFields].sort(compareStrings),
    reqMembers: [...members].sort(compareStrings),
    entityReferences: [...entityRefs].sort(compareStrings),
  };
}

function pushDiag(
  ctx: AnalysisContext,
  file: string,
  node: Node,
  code: string,
  severity: 'info' | 'warning',
  message: string,
): void {
  ctx.diagnostics.push({
    code,
    severity,
    file,
    line: lineOf(node),
    column: columnOf(node),
    message,
  });
}

function spanOf(node: Node): CapSourceSpan {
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

function lineOf(node: Node): number {
  return node.getSourceFile().getLineAndColumnAtPos(node.getStart()).line;
}

function columnOf(node: Node): number {
  return node.getSourceFile().getLineAndColumnAtPos(node.getStart()).column;
}

function truncate(text: string): string {
  const flat = text.replace(/\s+/g, ' ');
  return flat.length > SELECTOR_TEXT_LIMIT ? `${flat.slice(0, SELECTOR_TEXT_LIMIT - 1)}…` : flat;
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
