import path from 'node:path';
import {
  Node,
  SyntaxKind,
  type ArrayLiteralExpression,
  type CallExpression,
  type Expression,
  type ObjectLiteralExpression,
  type SourceFile,
} from 'ts-morph';
import { openFrontendProject, relativePosix } from './project.js';
import type { AnalyzeOptions } from './types.js';

export type TanStackProvenance = 'observed' | 'inferred' | 'ambiguous' | 'unresolved';

export interface ResolvedQueryKey {
  /** Canonical tuple segments, e.g. ['orders', 'detail', '{id}']. Empty when dynamic. */
  readonly segments: readonly string[];
  /** Leading literal string segments used for TanStack prefix matching, e.g. ['orders', 'detail']. */
  readonly staticPrefix: readonly string[];
  /** Canonical key string like `["orders","detail","{id}"]` or `dynamic:<expr>`. */
  readonly canonicalKey: string;
  readonly dynamic: boolean;
  readonly factoryName?: string;
  readonly provenance: TanStackProvenance;
  readonly rawText: string;
}

export interface TanStackQueryFactory {
  readonly id: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly entries: readonly {
    readonly member: string;
    readonly key: ResolvedQueryKey;
  }[];
}

export interface TanStackQueryHook {
  readonly id: string;
  readonly hookKind: 'useQuery' | 'useSuspenseQuery' | 'useInfiniteQuery';
  readonly enclosingSymbol?: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly queryKey: ResolvedQueryKey;
  readonly queryFnTargets: readonly string[];
  readonly inlineApiPaths: readonly string[];
  readonly provenance: TanStackProvenance;
}

export type CacheEffectKind =
  | 'invalidateQueries'
  | 'setQueryData'
  | 'setQueriesData'
  | 'getQueryData'
  | 'refetchQueries'
  | 'removeQueries';

export interface TanStackCacheEffect {
  readonly kind: CacheEffectKind;
  readonly key: ResolvedQueryKey;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly callbackName?: 'onSuccess' | 'onSettled' | 'onMutate' | 'standalone';
  readonly enclosingSymbol?: string;
  readonly provenance: TanStackProvenance;
}

export interface TanStackMutationHook {
  readonly id: string;
  readonly enclosingSymbol?: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly mutationFnTargets: readonly string[];
  readonly inlineApiCalls: readonly { readonly method: string; readonly path: string }[];
  readonly cacheEffects: readonly TanStackCacheEffect[];
  /** True when onSuccess/onSettled calls an opaque helper or callback that may handle caching elsewhere. */
  readonly hasOpaqueCacheCallback: boolean;
  readonly provenance: TanStackProvenance;
}

export interface TanStackInvalidationLink {
  readonly mutationId: string;
  readonly queryId: string;
  readonly effectKind: CacheEffectKind;
  readonly effectKey: string;
  readonly queryKey: string;
  readonly matchKind: 'exact' | 'prefix';
  readonly provenance: TanStackProvenance;
}

export interface TanStackDiagnostic {
  readonly severity: 'info' | 'warning';
  readonly code:
    | 'TANSTACK_DYNAMIC_QUERY_KEY'
    | 'TANSTACK_AMBIGUOUS_INVALIDATION'
    | 'TANSTACK_MISSING_INVALIDATION_CANDIDATE';
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly provenance: TanStackProvenance;
  readonly evidence: readonly string[];
}

export interface TanStackQueryAnalysis {
  readonly detected: boolean;
  readonly filesScanned: readonly string[];
  readonly factories: readonly TanStackQueryFactory[];
  readonly queries: readonly TanStackQueryHook[];
  readonly mutations: readonly TanStackMutationHook[];
  readonly standaloneCacheEffects: readonly TanStackCacheEffect[];
  readonly invalidationLinks: readonly TanStackInvalidationLink[];
  readonly diagnostics: readonly TanStackDiagnostic[];
}

const QUERY_HOOK_NAMES = new Set(['useQuery', 'useSuspenseQuery', 'useInfiniteQuery']);
const CACHE_METHOD_NAMES = new Set<CacheEffectKind>([
  'invalidateQueries',
  'setQueryData',
  'setQueriesData',
  'getQueryData',
  'refetchQueries',
  'removeQueries',
]);

/**
 * Pure static prefix matching following TanStack Query hierarchical tuple semantics:
 * `['orders']` matches `['orders']`, `['orders', 'list']`, `['orders', '{id}']`.
 */
export function matchQueryKeyPrefix(
  effectKey: ResolvedQueryKey,
  queryKey: ResolvedQueryKey,
): 'exact' | 'prefix' | null {
  if (effectKey.dynamic || queryKey.dynamic) return null;
  if (effectKey.segments.length === 0 || queryKey.segments.length === 0) return null;
  if (effectKey.segments.length > queryKey.segments.length) return null;

  for (let i = 0; i < effectKey.segments.length; i += 1) {
    const eSeg = effectKey.segments[i]!;
    const qSeg = queryKey.segments[i]!;
    const eParam = eSeg.startsWith('{') && eSeg.endsWith('}');
    const qParam = qSeg.startsWith('{') && qSeg.endsWith('}');
    if (eParam && qParam) continue;
    if (eParam !== qParam) {
      // Static segment vs parameter slot at same index: only match if effect is shorter prefix before params
      return null;
    }
    if (eSeg !== qSeg) return null;
  }
  return effectKey.segments.length === queryKey.segments.length ? 'exact' : 'prefix';
}

export function analyzeTanStackQuery(options: AnalyzeOptions): TanStackQueryAnalysis {
  const { project, files } = openFrontendProject(options);
  const projectRoot = path.resolve(options.projectRoot);

  const sourceFiles = project
    .getSourceFiles()
    .filter((sf) => files.some((f) => path.resolve(f) === path.resolve(sf.getFilePath())))
    .sort((a, b) =>
      relativePosix(projectRoot, a.getFilePath()).localeCompare(
        relativePosix(projectRoot, b.getFilePath()),
      ),
    );

  const filesScanned = sourceFiles.map((sf) => relativePosix(projectRoot, sf.getFilePath()));

  let hasReactQueryImport = false;
  for (const sf of sourceFiles) {
    for (const imp of sf.getImportDeclarations()) {
      const mod = imp.getModuleSpecifierValue();
      if (mod === '@tanstack/react-query' || mod === 'react-query') {
        hasReactQueryImport = true;
      }
    }
  }

  // Pass 1: collect query-key factories (objects & functions returning tuple arrays)
  const factoryLookup = new Map<string, ResolvedQueryKey>();
  const factories: TanStackQueryFactory[] = [];

  for (const sf of sourceFiles) {
    const rel = relativePosix(projectRoot, sf.getFilePath());
    collectFactories(sf, rel, factoryLookup, factories);
  }

  // Pass 2: collect useQuery, useMutation, and standalone cache effects
  const queries: TanStackQueryHook[] = [];
  const mutations: TanStackMutationHook[] = [];
  const standaloneCacheEffects: TanStackCacheEffect[] = [];
  const diagnostics: TanStackDiagnostic[] = [];
  const handledCacheCallNodes = new Set<number>();

  for (const sf of sourceFiles) {
    const rel = relativePosix(projectRoot, sf.getFilePath());
    const rqImports = getReactQueryImports(sf);
    if (rqImports.size > 0) hasReactQueryImport = true;

    for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const calleeName = resolveImportedCallee(call, rqImports);
      if (calleeName && QUERY_HOOK_NAMES.has(calleeName)) {
        const parsed = parseQueryHook(
          call,
          calleeName as TanStackQueryHook['hookKind'],
          rel,
          sf,
          factoryLookup,
          diagnostics,
        );
        if (parsed) queries.push(parsed);
      } else if (calleeName === 'useMutation') {
        const parsed = parseMutationHook(
          call,
          rel,
          sf,
          factoryLookup,
          handledCacheCallNodes,
          diagnostics,
        );
        if (parsed) mutations.push(parsed);
      }
    }

    // Standalone cache reads/updates (e.g., getQueryData / setQueryData / invalidateQueries outside useMutation)
    for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      if (handledCacheCallNodes.has(call.getStart())) continue;
      const effect = parseCacheEffectCall(call, rel, sf, factoryLookup, 'standalone');
      if (effect) {
        hasReactQueryImport = true;
        standaloneCacheEffects.push(effect);
      }
    }
  }

  // Pass 3: match mutation cache effects to dependent queries via exact/prefix key matching
  const invalidationLinks: TanStackInvalidationLink[] = [];
  for (const mutation of mutations) {
    for (const effect of mutation.cacheEffects) {
      if (effect.key.dynamic) {
        diagnostics.push({
          severity: 'warning',
          code: 'TANSTACK_AMBIGUOUS_INVALIDATION',
          file: effect.file,
          line: effect.line,
          column: effect.column,
          message: `${effect.kind} uses a dynamic queryKey (${effect.key.rawText}); affected queries cannot be statically determined.`,
          provenance: 'ambiguous',
          evidence: [`${effect.kind} ${effect.file}:${effect.line}:${effect.column}`],
        });
        continue;
      }
      for (const query of queries) {
        const match = matchQueryKeyPrefix(effect.key, query.queryKey);
        if (!match) continue;
        invalidationLinks.push({
          mutationId: mutation.id,
          queryId: query.id,
          effectKind: effect.kind,
          effectKey: effect.key.canonicalKey,
          queryKey: query.queryKey.canonicalKey,
          matchKind: match,
          provenance: match === 'exact' ? 'observed' : 'inferred',
        });
      }
    }
  }

  // Pass 4: low-false-positive missing-invalidation candidate warnings
  // Only emit when mutation has NO cache effects, NO opaque onSuccess helper,
  // calls a write HTTP operation on a resource collection, AND a useQuery reads that same collection.
  const queryResources = new Map<string, TanStackQueryHook[]>();
  for (const q of queries) {
    const resources = new Set<string>();
    for (const p of q.inlineApiPaths) {
      const col = extractResourceCollection(p);
      if (col) resources.add(col);
    }
    for (const fn of q.queryFnTargets) {
      const col = inferCollectionFromFnName(fn);
      if (col) resources.add(col);
    }
    if (!q.queryKey.dynamic && q.queryKey.staticPrefix[0]) {
      resources.add(normalizeResourceToken(q.queryKey.staticPrefix[0]));
    }
    for (const r of resources) {
      const list = queryResources.get(r) ?? [];
      list.push(q);
      queryResources.set(r, list);
    }
  }

  for (const m of mutations) {
    const hasAnyCacheStrategy = m.cacheEffects.some(
      (e) =>
        e.kind === 'invalidateQueries' ||
        e.kind === 'setQueryData' ||
        e.kind === 'setQueriesData' ||
        e.kind === 'refetchQueries' ||
        e.kind === 'removeQueries',
    );
    if (hasAnyCacheStrategy || m.hasOpaqueCacheCallback) continue;

    // Require clear static write-resource evidence so unrelated mutations never false-positive
    const mutatedResources = new Set<string>();
    for (const call of m.inlineApiCalls) {
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(call.method.toUpperCase())) {
        const col = extractResourceCollection(call.path);
        if (col) mutatedResources.add(col);
      }
    }
    for (const fn of m.mutationFnTargets) {
      if (/^(create|update|delete|remove|patch|save|archive)/i.test(fn)) {
        const col = inferCollectionFromFnName(fn);
        if (col) mutatedResources.add(col);
      }
    }

    const matchingQueries: TanStackQueryHook[] = [];
    for (const res of mutatedResources) {
      const hits = queryResources.get(res);
      if (hits) matchingQueries.push(...hits);
    }
    if (matchingQueries.length > 0) {
      const keys = [...new Set(matchingQueries.map((q) => q.queryKey.canonicalKey))].sort();
      diagnostics.push({
        severity: 'warning',
        code: 'TANSTACK_MISSING_INVALIDATION_CANDIDATE',
        file: m.file,
        line: m.line,
        column: m.column,
        message: `Potential missing cache invalidation: mutation ${m.enclosingSymbol ?? m.id} updates resource(s) [${[...mutatedResources].join(', ')}] read by query key(s) ${keys.join(', ')}, with no static invalidateQueries/setQueryData detected. Verify whether cache refresh is intentionally omitted or handled elsewhere.`,
        provenance: 'inferred',
        evidence: [
          `mutation ${m.file}:${m.line}:${m.column}`,
          ...keys.map((k) => `matching-query-key ${k}`),
        ],
      });
    }
  }

  return {
    detected: hasReactQueryImport || queries.length > 0 || mutations.length > 0 || standaloneCacheEffects.length > 0,
    filesScanned,
    factories: factories.sort((a, b) => a.id.localeCompare(b.id)),
    queries: queries.sort((a, b) => a.id.localeCompare(b.id)),
    mutations: mutations.sort((a, b) => a.id.localeCompare(b.id)),
    standaloneCacheEffects: standaloneCacheEffects.sort(
      (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column,
    ),
    invalidationLinks: invalidationLinks.sort(
      (a, b) => a.mutationId.localeCompare(b.mutationId) || a.queryId.localeCompare(b.queryId),
    ),
    diagnostics: diagnostics.sort(
      (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.code.localeCompare(b.code),
    ),
  };
}

function getReactQueryImports(sf: SourceFile): Map<string, string> {
  const map = new Map<string, string>();
  for (const imp of sf.getImportDeclarations()) {
    const mod = imp.getModuleSpecifierValue();
    if (mod !== '@tanstack/react-query' && mod !== 'react-query') continue;
    for (const named of imp.getNamedImports()) {
      const local = named.getAliasNode()?.getText() ?? named.getName();
      map.set(local, named.getName());
    }
  }
  return map;
}

function resolveImportedCallee(call: CallExpression, imports: ReadonlyMap<string, string>): string | null {
  const expr = call.getExpression();
  if (Node.isIdentifier(expr)) {
    return imports.get(expr.getText()) ?? null;
  }
  return null;
}

function collectFactories(
  sf: SourceFile,
  rel: string,
  lookup: Map<string, ResolvedQueryKey>,
  factories: TanStackQueryFactory[],
): void {
  // 1. Object-based key factories: `export const orderKeys = { all: ['orders'] as const, detail: (id: string) => [...orderKeys.all, id] as const }`
  for (const decl of sf.getVariableDeclarations()) {
    const name = decl.getName();
    const init = unwrapAsConst(decl.getInitializer());
    if (!init) continue;
    const pos = lineCol(sf, decl.getStart());

    if (Node.isObjectLiteralExpression(init) && /key/i.test(name)) {
      const entries: { member: string; key: ResolvedQueryKey }[] = [];
      for (const prop of init.getProperties()) {
        if (Node.isPropertyAssignment(prop)) {
          const member = prop.getName();
          const val = unwrapAsConst(prop.getInitializer());
          const key = resolveFactoryValue(val, `${name}.${member}`, lookup);
          if (key) {
            lookup.set(`${name}.${member}`, key);
            entries.push({ member, key });
          }
        } else if (Node.isMethodDeclaration(prop)) {
          const member = prop.getName();
          const ret = findSingleReturnedExpression(prop);
          const key = resolveFactoryValue(unwrapAsConst(ret), `${name}.${member}`, lookup);
          if (key) {
            lookup.set(`${name}.${member}`, key);
            entries.push({ member, key });
          }
        }
      }
      if (entries.length > 0) {
        factories.push({
          id: `tanstack:factory:${rel}:${name}`,
          name,
          file: rel,
          line: pos.line,
          column: pos.column,
          entries,
        });
      }
    } else if (Node.isArrayLiteralExpression(init) && /key/i.test(name)) {
      const key = resolveKeyArray(init, lookup, name);
      lookup.set(name, key);
      factories.push({
        id: `tanstack:factory:${rel}:${name}`,
        name,
        file: rel,
        line: pos.line,
        column: pos.column,
        entries: [{ member: 'default', key }],
      });
    } else if ((Node.isArrowFunction(init) || Node.isFunctionExpression(init)) && /key/i.test(name)) {
      const bodyExpr = extractFunctionReturnExpr(init);
      const key = resolveFactoryValue(unwrapAsConst(bodyExpr), name, lookup);
      if (key) {
        lookup.set(name, key);
        factories.push({
          id: `tanstack:factory:${rel}:${name}`,
          name,
          file: rel,
          line: pos.line,
          column: pos.column,
          entries: [{ member: 'call', key }],
        });
      }
    }
  }

  // 2. Function declarations returning query key arrays: `export function getOrderKey(id: string) { return ['orders', id] as const; }`
  for (const fn of sf.getFunctions()) {
    const name = fn.getName();
    if (!name || !/key/i.test(name)) continue;
    const ret = findSingleReturnedExpression(fn);
    const key = resolveFactoryValue(unwrapAsConst(ret), name, lookup);
    if (key) {
      const pos = lineCol(sf, fn.getStart());
      lookup.set(name, key);
      factories.push({
        id: `tanstack:factory:${rel}:${name}`,
        name,
        file: rel,
        line: pos.line,
        column: pos.column,
        entries: [{ member: 'call', key }],
      });
    }
  }
}

function resolveFactoryValue(
  expr: Expression | undefined,
  factoryName: string,
  lookup: ReadonlyMap<string, ResolvedQueryKey>,
): ResolvedQueryKey | null {
  if (!expr) return null;
  if (Node.isArrayLiteralExpression(expr)) {
    return resolveKeyArray(expr, lookup, factoryName);
  }
  if (Node.isArrowFunction(expr) || Node.isFunctionExpression(expr)) {
    const inner = unwrapAsConst(extractFunctionReturnExpr(expr));
    if (inner && Node.isArrayLiteralExpression(inner)) {
      return resolveKeyArray(inner, lookup, factoryName);
    }
  }
  return null;
}

function resolveQueryKeyExpr(
  expr: Expression | undefined,
  lookup: ReadonlyMap<string, ResolvedQueryKey>,
): ResolvedQueryKey {
  if (!expr) {
    return {
      segments: [],
      staticPrefix: [],
      canonicalKey: 'dynamic:<missing>',
      dynamic: true,
      provenance: 'unresolved',
      rawText: '<missing>',
    };
  }
  const unwrapped = unwrapAsConst(expr) ?? expr;
  const rawText = unwrapped.getText().trim();

  if (Node.isArrayLiteralExpression(unwrapped)) {
    return resolveKeyArray(unwrapped, lookup);
  }
  if (Node.isPropertyAccessExpression(unwrapped) || Node.isIdentifier(unwrapped)) {
    const found = lookup.get(rawText);
    if (found) return { ...found, rawText };
  }
  if (Node.isCallExpression(unwrapped)) {
    const callee = unwrapped.getExpression().getText().trim();
    const found = lookup.get(callee);
    if (found) {
      // Substitute static literal args where available in parameter slots
      const args = unwrapped.getArguments();
      let argIdx = 0;
      const substituted = found.segments.map((seg) => {
        if (seg.startsWith('{') && seg.endsWith('}')) {
          const arg = args[argIdx++];
          if (arg && Node.isStringLiteral(arg)) return arg.getLiteralValue();
          if (arg && Node.isNumericLiteral(arg)) return String(arg.getLiteralValue());
        }
        return seg;
      });
      return {
        ...found,
        segments: substituted,
        staticPrefix: leadingLiterals(substituted),
        canonicalKey: JSON.stringify(substituted),
        rawText,
        factoryName: callee,
      };
    }
  }
  return {
    segments: [],
    staticPrefix: [],
    canonicalKey: `dynamic:${rawText}`,
    dynamic: true,
    provenance: 'unresolved',
    rawText,
  };
}

function resolveKeyArray(
  arr: ArrayLiteralExpression,
  lookup: ReadonlyMap<string, ResolvedQueryKey>,
  factoryName?: string,
): ResolvedQueryKey {
  const segments: string[] = [];
  let hasSpreadOrInferred = false;

  for (const el of arr.getElements()) {
    if (Node.isSpreadElement(el)) {
      hasSpreadOrInferred = true;
      const spreadExpr = el.getExpression();
      const resolved = resolveQueryKeyExpr(spreadExpr, lookup);
      if (resolved.dynamic) {
        return {
          segments: [],
          staticPrefix: [],
          canonicalKey: `dynamic:${arr.getText().trim()}`,
          dynamic: true,
          ...(factoryName ? { factoryName } : {}),
          provenance: 'unresolved',
          rawText: arr.getText().trim(),
        };
      }
      segments.push(...resolved.segments);
    } else if (Node.isStringLiteral(el) || Node.isNoSubstitutionTemplateLiteral(el)) {
      segments.push(el.getLiteralValue());
    } else if (Node.isNumericLiteral(el)) {
      segments.push(String(el.getLiteralValue()));
    } else if (Node.isIdentifier(el)) {
      // First element being a dynamic identifier means root prefix is unknown!
      if (segments.length === 0) {
        return {
          segments: [],
          staticPrefix: [],
          canonicalKey: `dynamic:${arr.getText().trim()}`,
          dynamic: true,
          ...(factoryName ? { factoryName } : {}),
          provenance: 'unresolved',
          rawText: arr.getText().trim(),
        };
      }
      segments.push(`{${el.getText()}}`);
      hasSpreadOrInferred = true;
    } else if (Node.isPropertyAccessExpression(el) || Node.isObjectLiteralExpression(el)) {
      if (segments.length === 0) {
        return {
          segments: [],
          staticPrefix: [],
          canonicalKey: `dynamic:${arr.getText().trim()}`,
          dynamic: true,
          ...(factoryName ? { factoryName } : {}),
          provenance: 'unresolved',
          rawText: arr.getText().trim(),
        };
      }
      segments.push(`{${el.getText().replace(/\s+/g, '')}}`);
      hasSpreadOrInferred = true;
    } else {
      return {
        segments: [],
        staticPrefix: [],
        canonicalKey: `dynamic:${arr.getText().trim()}`,
        dynamic: true,
        ...(factoryName ? { factoryName } : {}),
        provenance: 'unresolved',
        rawText: arr.getText().trim(),
      };
    }
  }

  return {
    segments,
    staticPrefix: leadingLiterals(segments),
    canonicalKey: JSON.stringify(segments),
    dynamic: false,
    ...(factoryName ? { factoryName } : {}),
    provenance: hasSpreadOrInferred ? 'inferred' : 'observed',
    rawText: arr.getText().trim(),
  };
}

function leadingLiterals(segments: readonly string[]): string[] {
  const out: string[] = [];
  for (const seg of segments) {
    if (seg.startsWith('{') && seg.endsWith('}')) break;
    out.push(seg);
  }
  return out;
}

function parseQueryHook(
  call: CallExpression,
  hookKind: TanStackQueryHook['hookKind'],
  rel: string,
  sf: SourceFile,
  lookup: ReadonlyMap<string, ResolvedQueryKey>,
  diagnostics: TanStackDiagnostic[],
): TanStackQueryHook | null {
  const arg0 = call.getArguments()[0];
  if (!arg0 || !Node.isObjectLiteralExpression(arg0)) return null;
  const pos = lineCol(sf, call.getStart());
  const enclosingSymbol = findEnclosingSymbolName(call);

  const keyExpr = getObjectPropInitializer(arg0, 'queryKey');
  const queryKey = resolveQueryKeyExpr(keyExpr, lookup);
  if (queryKey.dynamic) {
    diagnostics.push({
      severity: 'warning',
      code: 'TANSTACK_DYNAMIC_QUERY_KEY',
      file: rel,
      line: pos.line,
      column: pos.column,
      message: `${hookKind} uses a dynamic queryKey (${queryKey.rawText}) that cannot be statically matched.`,
      provenance: 'unresolved',
      evidence: [`${hookKind} ${rel}:${pos.line}:${pos.column}`],
    });
  }

  const fnExpr = getObjectPropInitializer(arg0, 'queryFn');
  const queryFnTargets = extractFnTargets(fnExpr);
  const inlineApiPaths = extractInlineApiCalls(fnExpr).map((c) => c.path);

  return {
    id: `tanstack:query:${rel}:${pos.line}:${pos.column}`,
    hookKind,
    ...(enclosingSymbol ? { enclosingSymbol } : {}),
    file: rel,
    line: pos.line,
    column: pos.column,
    queryKey,
    queryFnTargets,
    inlineApiPaths,
    provenance: queryKey.dynamic ? 'unresolved' : queryKey.provenance,
  };
}

function parseMutationHook(
  call: CallExpression,
  rel: string,
  sf: SourceFile,
  lookup: ReadonlyMap<string, ResolvedQueryKey>,
  handledCacheCallNodes: Set<number>,
  diagnostics: TanStackDiagnostic[],
): TanStackMutationHook | null {
  const arg0 = call.getArguments()[0];
  if (!arg0 || !Node.isObjectLiteralExpression(arg0)) return null;
  const pos = lineCol(sf, call.getStart());
  const enclosingSymbol = findEnclosingSymbolName(call);

  const fnExpr = getObjectPropInitializer(arg0, 'mutationFn');
  const mutationFnTargets = extractFnTargets(fnExpr);
  const inlineApiCalls = extractInlineApiCalls(fnExpr);

  const cacheEffects: TanStackCacheEffect[] = [];
  let hasOpaqueCacheCallback = false;

  for (const cbName of ['onSuccess', 'onSettled', 'onMutate'] as const) {
    const cbExpr = getObjectPropInitializer(arg0, cbName);
    if (!cbExpr) continue;
    // If callback is an identifier reference (e.g., `onSuccess: handleOrderUpdated`), treat as opaque helper
    if (Node.isIdentifier(cbExpr) || Node.isPropertyAccessExpression(cbExpr)) {
      hasOpaqueCacheCallback = true;
      continue;
    }
    let foundKnownCacheCall = false;
    let foundOtherCall = false;
    for (const innerCall of cbExpr.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const eff = parseCacheEffectCall(innerCall, rel, sf, lookup, cbName);
      if (eff) {
        handledCacheCallNodes.add(innerCall.getStart());
        cacheEffects.push(eff);
        foundKnownCacheCall = true;
      } else {
        foundOtherCall = true;
      }
    }
    if (!foundKnownCacheCall && foundOtherCall) {
      hasOpaqueCacheCallback = true;
    }
  }

  void diagnostics;
  return {
    id: `tanstack:mutation:${rel}:${pos.line}:${pos.column}`,
    ...(enclosingSymbol ? { enclosingSymbol } : {}),
    file: rel,
    line: pos.line,
    column: pos.column,
    mutationFnTargets,
    inlineApiCalls,
    cacheEffects,
    hasOpaqueCacheCallback,
    provenance: 'observed',
  };
}

function parseCacheEffectCall(
  call: CallExpression,
  rel: string,
  sf: SourceFile,
  lookup: ReadonlyMap<string, ResolvedQueryKey>,
  callbackName: TanStackCacheEffect['callbackName'],
): TanStackCacheEffect | null {
  const expr = call.getExpression();
  if (!Node.isPropertyAccessExpression(expr)) return null;
  const methodName = expr.getName();
  if (!CACHE_METHOD_NAMES.has(methodName as CacheEffectKind)) return null;

  const kind = methodName as CacheEffectKind;
  const arg0 = call.getArguments()[0];
  let keyExpr: Expression | undefined;
  if (arg0 && Node.isObjectLiteralExpression(arg0)) {
    keyExpr = getObjectPropInitializer(arg0, 'queryKey');
  } else if (arg0 && Node.isExpression(arg0)) {
    keyExpr = arg0;
  }

  const key = resolveQueryKeyExpr(keyExpr, lookup);
  const pos = lineCol(sf, call.getStart());
  const enclosingSymbol = findEnclosingSymbolName(call);
  return {
    kind,
    key,
    file: rel,
    line: pos.line,
    column: pos.column,
    ...(callbackName ? { callbackName } : {}),
    ...(enclosingSymbol ? { enclosingSymbol } : {}),
    provenance: key.dynamic ? 'unresolved' : key.provenance,
  };
}

function extractFnTargets(expr: Expression | undefined): string[] {
  if (!expr) return [];
  const targets = new Set<string>();
  if (Node.isIdentifier(expr)) {
    targets.add(expr.getText());
    return [...targets];
  }
  if (Node.isPropertyAccessExpression(expr)) {
    targets.add(expr.getName());
    return [...targets];
  }
  for (const call of expr.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const callee = call.getExpression();
    if (Node.isIdentifier(callee)) {
      const name = callee.getText();
      if (name !== 'fetch') targets.add(name);
    } else if (Node.isPropertyAccessExpression(callee)) {
      const obj = callee.getExpression().getText();
      const prop = callee.getName();
      if (obj !== 'axios' && obj !== 'JSON' && prop !== 'json') {
        targets.add(prop);
      }
    }
  }
  return [...targets].sort((a, b) => a.localeCompare(b));
}

function extractInlineApiCalls(
  expr: Expression | undefined,
): { readonly method: string; readonly path: string }[] {
  if (!expr) return [];
  const out: { method: string; path: string }[] = [];
  for (const call of expr.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const callee = call.getExpression();
    if (Node.isIdentifier(callee) && callee.getText() === 'fetch') {
      const urlArg = call.getArguments()[0];
      const url = extractStaticUrlPath(urlArg);
      if (!url) continue;
      let method = 'GET';
      const optArg = call.getArguments()[1];
      if (optArg && Node.isObjectLiteralExpression(optArg)) {
        const mInit = getObjectPropInitializer(optArg, 'method');
        if (mInit && Node.isStringLiteral(mInit)) {
          method = mInit.getLiteralValue().toUpperCase();
        }
      }
      out.push({ method, path: url });
    } else if (Node.isPropertyAccessExpression(callee)) {
      const mName = callee.getName().toLowerCase();
      if (['get', 'post', 'put', 'patch', 'delete'].includes(mName)) {
        const url = extractStaticUrlPath(call.getArguments()[0]);
        if (url) out.push({ method: mName.toUpperCase(), path: url });
      }
    }
  }
  return out;
}

function extractStaticUrlPath(node: Node | undefined): string | null {
  if (!node) return null;
  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) {
    return node.getLiteralValue();
  }
  if (Node.isTemplateExpression(node)) {
    let text = node.getHead().getLiteralText();
    for (const span of node.getTemplateSpans()) {
      text += `{${span.getExpression().getText().replace(/[^A-Za-z0-9_]/g, '') || 'param'}}`;
      text += span.getLiteral().getLiteralText();
    }
    return text;
  }
  return null;
}

function extractResourceCollection(urlPath: string): string | null {
  const clean = urlPath.replace(/^https?:\/\/[^/]+/i, '').split('?')[0] ?? '';
  const segs = clean
    .split('/')
    .filter((s) => s.length > 0 && s !== 'api' && !/^v\d+$/i.test(s) && !s.startsWith('{') && !s.startsWith(':'));
  return segs[0] ? normalizeResourceToken(segs[0]) : null;
}

function inferCollectionFromFnName(fnName: string): string | null {
  const stripped = fnName.replace(
    /^(fetch|get|list|load|create|update|delete|remove|patch|save|archive|use)/i,
    '',
  );
  if (stripped.length < 3) return null;
  return normalizeResourceToken(stripped);
}

function normalizeResourceToken(token: string): string {
  const lower = token.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (lower.endsWith('ies') && lower.length > 4) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith('s') && lower.length > 3) return lower.slice(0, -1);
  return lower;
}

function getObjectPropInitializer(obj: ObjectLiteralExpression, name: string): Expression | undefined {
  const prop = obj.getProperty(name);
  if (!prop) return undefined;
  if (Node.isPropertyAssignment(prop)) return prop.getInitializer();
  if (Node.isShorthandPropertyAssignment(prop)) return prop.getNameNode();
  if (Node.isMethodDeclaration(prop)) return prop as unknown as Expression;
  return undefined;
}

function unwrapAsConst(node: Node | undefined): Expression | undefined {
  if (!node) return undefined;
  if (Node.isAsExpression(node) || Node.isParenthesizedExpression(node) || Node.isSatisfiesExpression(node)) {
    return unwrapAsConst(node.getExpression());
  }
  return Node.isExpression(node) ? node : undefined;
}

function extractFunctionReturnExpr(fn: Node): Expression | undefined {
  if (Node.isArrowFunction(fn)) {
    const body = fn.getBody();
    if (Node.isBlock(body)) return findSingleReturnedExpression(fn);
    return Node.isExpression(body) ? body : undefined;
  }
  return findSingleReturnedExpression(fn);
}

function findSingleReturnedExpression(fn: Node): Expression | undefined {
  const rets = fn.getDescendantsOfKind(SyntaxKind.ReturnStatement);
  return rets[0]?.getExpression();
}

function findEnclosingSymbolName(node: Node): string | undefined {
  let cur = node.getParent();
  while (cur) {
    if (Node.isFunctionDeclaration(cur) && cur.getName()) return cur.getName();
    if (Node.isMethodDeclaration(cur)) return cur.getName();
    if (Node.isVariableDeclaration(cur)) {
      const init = cur.getInitializer();
      if (init && (Node.isArrowFunction(init) || Node.isFunctionExpression(init))) {
        return cur.getName();
      }
    }
    cur = cur.getParent();
  }
  return undefined;
}

function lineCol(sf: SourceFile, pos: number): { line: number; column: number } {
  const lc = sf.getLineAndColumnAtPos(pos);
  return { line: lc.line, column: lc.column };
}
