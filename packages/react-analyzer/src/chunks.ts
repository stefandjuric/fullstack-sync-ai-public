import path from 'node:path';
import {
  Node,
  SyntaxKind,
  type ArrowFunction,
  type Block,
  type CallExpression,
  type ClassDeclaration,
  type Expression,
  type FunctionExpression,
  type JsxChild,
  type Node as MorphNode,
  type ReturnStatement,
  type SourceFile,
  type Statement,
  type VariableDeclaration,
  type VariableStatement,
} from 'ts-morph';
import { unwrapExpression } from './bindings.js';
import { isScannedFile, openFrontendProject, safeRelativePath } from './project.js';
import type { StructureNode } from './structure.js';
import type { AnalyzeOptions } from './types.js';

export const SOURCE_CHUNK_SCHEMA_VERSION = '1.0.0' as const;

export const DEFAULT_MAX_CHUNK_LINES = 60;
export const DEFAULT_MAX_CHUNK_CHARS = 2400;
const DEFAULT_HEADER_PREAMBLE_MAX_LINES = 15;
const DEFAULT_GROUP_TARGET_LINES = 28;
const DEFAULT_GROUP_TARGET_CHARS = 1200;

export const SOURCE_CHUNK_KINDS = [
  'function',
  'component',
  'hook',
  'validation-schema',
  'variable',
  'query-config',
  'mutation-config',
  'effect',
  'callback',
  'handler',
  'control-flow',
  'jsx-action-block',
  'jsx-section',
  'csharp-type',
  'csharp-method',
  'csharp-property',
  'csharp-endpoint',
  'csharp-validation',
  'csharp-ef-config',
  'csharp-test',
  'csharp-business-rule',
] as const;

export type SourceChunkKind = (typeof SOURCE_CHUNK_KINDS)[number];

export const SOURCE_CHUNK_COMPLETENESS = [
  'complete',
  'decomposed-header',
  'truncated-oversized',
] as const;

export type SourceChunkCompleteness = (typeof SOURCE_CHUNK_COMPLETENESS)[number];

/** Exact 1-based inclusive start and end source coordinates. */
export interface SourceChunkSpan {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

/**
 * Pure AST chunk descriptor emitted by `@fssync/react-analyzer` before source-provider
 * materialization, freshness verification, and secret redaction in `@fssync/core`.
 *
 * Identity stability:
 * - Deterministic for identical source bytes and extraction options across machines/OSes.
 * - Because `startLine:startColumn-endLine:endColumn` is part of `id` to disambiguate
 *   anonymous and sibling chunks (e.g., multiple `useEffect` hooks or JSX blocks),
 *   inserting or removing lines above a chunk changes its `id`. Downstream incremental
 *   indexers can match unchanged chunks across line shifts via
 *   `(file, kind, symbolName, enclosingSymbol, contentHash)`.
 */
export interface AstChunkDescriptor {
  schemaVersion: typeof SOURCE_CHUNK_SCHEMA_VERSION;
  id: string;
  file: string;
  kind: SourceChunkKind;
  symbolName: string | null;
  enclosingSymbol: string | null;
  span: SourceChunkSpan;
  graphNodeIds: string[];
  parentChunkId: string | null;
  childChunkIds: string[];
  completeness: SourceChunkCompleteness;
  oversized: boolean;
  originalSpan?: SourceChunkSpan;
}

export interface AstChunkExtractionOptions {
  /** Maximum lines per leaf chunk before decomposition or explicit oversized marking (default 60). */
  maxChunkLines?: number;
  /** Maximum characters per leaf chunk before decomposition or explicit oversized marking (default 2400). */
  maxChunkChars?: number;
}

export interface ProjectAstChunksResult {
  schemaVersion: typeof SOURCE_CHUNK_SCHEMA_VERSION;
  descriptors: AstChunkDescriptor[];
  fileHashes: Readonly<Record<string, string>>;
  filesAnalyzed: number;
}

const HOOK_NAME = /^use[A-Z]/;
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9_]*$/;
const HANDLER_NAME = /^(?:on|handle)[A-Z]/;

const QUERY_HOOK_NAMES = new Set([
  'useQuery',
  'useInfiniteQuery',
  'useSuspenseQuery',
  'useSuspenseInfiniteQuery',
  'useQueries',
  'useSuspenseQueries',
  'queryOptions',
  'infiniteQueryOptions',
]);

const MUTATION_HOOK_NAMES = new Set(['useMutation']);
const EFFECT_HOOK_NAMES = new Set(['useEffect', 'useLayoutEffect', 'useInsertionEffect']);
const CALLBACK_HOOK_NAMES = new Set(['useCallback', 'useMemo']);
const VALIDATION_ROOT_NAMES = new Set(['z', 'zod', 'yup', 'Joi', 'joi', 'v', 's', 'superstruct']);
const VALIDATION_METHOD_NAMES = new Set([
  'object',
  'string',
  'number',
  'boolean',
  'array',
  'enum',
  'union',
  'discriminatedUnion',
  'record',
  'tuple',
  'literal',
  'refine',
  'superRefine',
  'schema',
  'pipe',
]);

const INTERACTIVE_JSX_ATTRS = new Set([
  'onClick',
  'onSubmit',
  'onChange',
  'onInput',
  'onKeyDown',
  'onKeyUp',
  'onBlur',
  'onFocus',
  'onReset',
  'onDoubleClick',
]);

/**
 * Wrapper attributes that gate user interaction or visibility on an oversized JSX container
 * (e.g., `<fieldset disabled={!actions.canEdit || busy}>`). Preserved verbatim when
 * descending into the container's children.
 */
const CONDITIONAL_WRAPPER_JSX_ATTRS = new Set([
  'disabled',
  'hidden',
  'readOnly',
  'aria-disabled',
  'inert',
]);

const INTERACTIVE_JSX_TAGS = new Set(['Button', 'button', 'form', 'Form', 'a', 'Link']);

interface InternalChunkDraft {
  id: string;
  file: string;
  kind: SourceChunkKind;
  symbolName: string | null;
  enclosingSymbol: string | null;
  span: SourceChunkSpan;
  graphNodeIds: Set<string>;
  parentChunkId: string | null;
  childChunkIds: string[];
  completeness: SourceChunkCompleteness;
  oversized: boolean;
  originalSpan?: SourceChunkSpan;
}

interface Limits {
  maxLines: number;
  maxChars: number;
}

/**
 * Builds the deterministic chunk identifier from normalized file path, kind, symbol path,
 * and 1-based inclusive source span.
 */
export function buildChunkId(
  file: string,
  kind: SourceChunkKind,
  symbolName: string | null,
  enclosingSymbol: string | null,
  span: SourceChunkSpan,
): string {
  const symbolPart =
    enclosingSymbol && symbolName
      ? `${enclosingSymbol}.${symbolName}`
      : symbolName
        ? symbolName
        : enclosingSymbol
          ? `${enclosingSymbol}.(anonymous)`
          : '(module)';
  return `chunk:${file}:${kind}:${symbolPart}:${span.startLine}:${span.startColumn}-${span.endLine}:${span.endColumn}`;
}

/**
 * Extracts deterministic AST-aware chunk descriptors from an already-parsed ts-morph `SourceFile`.
 * Does not perform disk I/O, emit, or execute scanned code.
 */
export function extractAstChunksFromSourceFile(
  sourceFile: SourceFile,
  file: string,
  options?: AstChunkExtractionOptions & {
    structureNodes?: readonly StructureNode[];
  },
): AstChunkDescriptor[] {
  const limits: Limits = {
    maxLines: Math.max(5, options?.maxChunkLines ?? DEFAULT_MAX_CHUNK_LINES),
    maxChars: Math.max(200, options?.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS),
  };

  const fullText = sourceFile.getFullText();
  const normalizedLines = fullText.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n');
  const structureNodesForFile = (options?.structureNodes ?? []).filter(
    (node) => node.file === file && node.kind !== 'MODULE',
  );
  const structureByStart = new Map<string, StructureNode>();
  for (const node of structureNodesForFile) {
    structureByStart.set(`${node.line}:${node.column}`, node);
  }

  const drafts: InternalChunkDraft[] = [];
  const emittedIds = new Set<string>();

  processTopLevelStatements(sourceFile.getStatements());

  // Attach any remaining structure nodes inside leaf chunks (skipping decomposed headers
  // so children own their own structure node IDs).
  attachStructureNodes(drafts, structureNodesForFile);

  const descriptors: AstChunkDescriptor[] = drafts
    .map((draft) => ({
      schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
      id: draft.id,
      file: draft.file,
      kind: draft.kind,
      symbolName: draft.symbolName,
      enclosingSymbol: draft.enclosingSymbol,
      span: draft.span,
      graphNodeIds: [...draft.graphNodeIds].sort((a, b) => a.localeCompare(b)),
      parentChunkId: draft.parentChunkId,
      childChunkIds: [...draft.childChunkIds],
      completeness: draft.completeness,
      oversized: draft.oversized,
      ...(draft.originalSpan ? { originalSpan: draft.originalSpan } : {}),
    }))
    .sort(compareChunkDescriptors);

  return descriptors;

  function processTopLevelStatements(statements: readonly Statement[]): void {
    let pendingSmallVars: Statement[] = [];

    const flushPendingVars = (): void => {
      if (pendingSmallVars.length === 0) return;
      emitStatementGroup(pendingSmallVars, 'variable', null, null);
      pendingSmallVars = [];
    };

    for (const stmt of statements) {
      if (isSkippableTopLevel(stmt)) {
        flushPendingVars();
        continue;
      }

      if (Node.isFunctionDeclaration(stmt)) {
        flushPendingVars();
        const body = stmt.getBody();
        if (!body || !Node.isBlock(body)) continue;
        const name = stmt.getName() ?? (stmt.isDefaultExport() ? 'default' : '(anonymous)');
        const kind = classifyFunctionKind(stmt, name, null);
        emitFunctionLikeChunk(stmt, body, kind, name, null, null);
        continue;
      }

      if (Node.isClassDeclaration(stmt)) {
        flushPendingVars();
        emitClassDeclaration(stmt, null, null);
        continue;
      }

      if (Node.isVariableStatement(stmt)) {
        const classified = classifyVariableStatement(stmt, null);
        if (classified.functionLike) {
          flushPendingVars();
          const body = classified.functionLike.getBody();
          if (Node.isBlock(body)) {
            emitFunctionLikeChunk(
              stmt,
              body,
              classified.kind,
              classified.symbolName,
              null,
              null,
            );
          } else {
            emitLeafNode(stmt, classified.kind, classified.symbolName, null, null);
          }
          continue;
        }
        if (classified.kind !== 'variable' || isOversizedNode(stmt, limits)) {
          flushPendingVars();
          emitLeafNode(stmt, classified.kind, classified.symbolName, null, null);
          continue;
        }
        if (canCoalesceStatements(pendingSmallVars, stmt, limits)) {
          pendingSmallVars.push(stmt);
        } else {
          flushPendingVars();
          pendingSmallVars.push(stmt);
        }
        continue;
      }

      flushPendingVars();
      if (Node.isExpressionStatement(stmt)) {
        const kind = classifyExpressionStatement(stmt);
        emitLeafNode(stmt, kind, extractCallTargetName(stmt.getExpression()), null, null);
        continue;
      }

      if (isControlFlowStatement(stmt)) {
        emitLeafNode(stmt, 'control-flow', controlFlowLabel(stmt), null, null);
      }
    }

    flushPendingVars();
  }

  function emitClassDeclaration(
    cls: ClassDeclaration,
    enclosingSymbol: string | null,
    parentChunkId: string | null,
  ): void {
    const className = cls.getName() ?? (cls.isDefaultExport() ? 'default' : '(anonymous-class)');
    if (!isOversizedNode(cls, limits)) {
      emitLeafNode(cls, 'function', className, enclosingSymbol, parentChunkId);
      return;
    }

    const methods = cls.getMethods().filter((method) => Boolean(method.getBody()));
    if (methods.length === 0) {
      emitLeafNode(cls, 'function', className, enclosingSymbol, parentChunkId);
      return;
    }

    const fullSpan = nodeSpan(cls);
    const firstMethodSpan = nodeSpan(methods[0]!);
    const headerSpan: SourceChunkSpan =
      firstMethodSpan.startLine > fullSpan.startLine
        ? {
            startLine: fullSpan.startLine,
            startColumn: fullSpan.startColumn,
            endLine: firstMethodSpan.startLine - 1,
            endColumn: lineLength(firstMethodSpan.startLine - 1),
          }
        : {
            startLine: fullSpan.startLine,
            startColumn: fullSpan.startColumn,
            endLine: fullSpan.startLine,
            endColumn: lineLength(fullSpan.startLine),
          };

    const header = pushDraft({
      kind: 'function',
      symbolName: className,
      enclosingSymbol,
      span: headerSpan,
      parentChunkId,
      completeness: 'decomposed-header',
      oversized: true,
      originalSpan: fullSpan,
      structureAnchor: cls,
    });

    for (const method of methods) {
      const mName = method.getName();
      const body = method.getBody();
      if (body && Node.isBlock(body)) {
        emitFunctionLikeChunk(method, body, 'function', mName, className, header.id);
      } else {
        emitLeafNode(method, 'function', mName, className, header.id);
      }
    }
  }

  function emitFunctionLikeChunk(
    outerNode: MorphNode,
    body: Block,
    kind: SourceChunkKind,
    symbolName: string | null,
    enclosingSymbol: string | null,
    parentChunkId: string | null,
  ): void {
    if (!isOversizedNode(outerNode, limits)) {
      emitLeafNode(outerNode, kind, symbolName, enclosingSymbol, parentChunkId);
      return;
    }

    const statements = body.getStatements();
    if (statements.length === 0) {
      emitLeafNode(outerNode, kind, symbolName, enclosingSymbol, parentChunkId);
      return;
    }

    const fullSpan = nodeSpan(outerNode);
    const ownerName = symbolName ?? enclosingSymbol;

    // Include short leading hook/preamble declarations (up to 15 lines) inside the
    // decomposed header when they precede the first major semantic statement (query,
    // mutation, effect, nested function, validation schema, control-flow, or JSX return).
    let firstChildIndex = 0;
    while (firstChildIndex < statements.length) {
      const candidate = statements[firstChildIndex]!;
      const candSpan = nodeSpan(candidate);
      const linesWithHeader = candSpan.endLine - fullSpan.startLine + 1;
      if (linesWithHeader > DEFAULT_HEADER_PREAMBLE_MAX_LINES) break;
      if (!isSimplePreambleStatement(candidate)) break;
      firstChildIndex += 1;
    }

    const headerEndLine =
      firstChildIndex < statements.length
        ? Math.max(fullSpan.startLine, nodeSpan(statements[firstChildIndex]!).startLine - 1)
        : Math.min(fullSpan.endLine, fullSpan.startLine + DEFAULT_HEADER_PREAMBLE_MAX_LINES - 1);

    const headerSpan: SourceChunkSpan = {
      startLine: fullSpan.startLine,
      startColumn: fullSpan.startColumn,
      endLine: headerEndLine,
      endColumn: lineLength(headerEndLine),
    };

    const header = pushDraft({
      kind,
      symbolName,
      enclosingSymbol,
      span: headerSpan,
      parentChunkId,
      completeness: 'decomposed-header',
      oversized: true,
      originalSpan: fullSpan,
      structureAnchor: outerNode,
    });

    const bodyStatements = statements.slice(firstChildIndex);
    emitDecomposedStatements(bodyStatements, ownerName, header.id);
  }

  function emitDecomposedStatements(
    statements: readonly Statement[],
    ownerSymbol: string | null,
    parentChunkId: string,
  ): void {
    let pendingVars: Statement[] = [];
    let pendingControlFlow: Statement[] = [];

    const flushVars = (): void => {
      if (pendingVars.length === 0) return;
      emitStatementGroup(pendingVars, 'variable', ownerSymbol, parentChunkId);
      pendingVars = [];
    };

    const flushControlFlow = (): void => {
      if (pendingControlFlow.length === 0) return;
      emitStatementGroup(pendingControlFlow, 'control-flow', ownerSymbol, parentChunkId);
      pendingControlFlow = [];
    };

    for (const stmt of statements) {
      if (Node.isFunctionDeclaration(stmt)) {
        const body = stmt.getBody();
        if (body && Node.isBlock(body)) {
          flushVars();
          flushControlFlow();
          const name = stmt.getName() ?? '(anonymous)';
          const fnKind = classifyFunctionKind(stmt, name, ownerSymbol);
          emitFunctionLikeChunk(stmt, body, fnKind, name, ownerSymbol, parentChunkId);
          continue;
        }
      }

      if (Node.isVariableStatement(stmt)) {
        flushControlFlow();
        const classified = classifyVariableStatement(stmt, ownerSymbol);
        if (classified.functionLike) {
          flushVars();
          const body = classified.functionLike.getBody();
          if (Node.isBlock(body)) {
            emitFunctionLikeChunk(
              stmt,
              body,
              classified.kind,
              classified.symbolName,
              ownerSymbol,
              parentChunkId,
            );
          } else {
            emitLeafNode(stmt, classified.kind, classified.symbolName, ownerSymbol, parentChunkId);
          }
          continue;
        }
        if (classified.kind !== 'variable' || isOversizedNode(stmt, limits)) {
          flushVars();
          emitLeafNode(stmt, classified.kind, classified.symbolName, ownerSymbol, parentChunkId);
          continue;
        }
        if (canCoalesceStatements(pendingVars, stmt, limits)) {
          pendingVars.push(stmt);
        } else {
          flushVars();
          pendingVars.push(stmt);
        }
        continue;
      }

      if (Node.isExpressionStatement(stmt)) {
        const exprKind = classifyExpressionStatement(stmt);
        if (exprKind !== 'variable' || isOversizedNode(stmt, limits)) {
          flushVars();
          flushControlFlow();
          emitLeafNode(
            stmt,
            exprKind,
            extractCallTargetName(stmt.getExpression()),
            ownerSymbol,
            parentChunkId,
          );
          continue;
        }
        flushControlFlow();
        if (canCoalesceStatements(pendingVars, stmt, limits)) {
          pendingVars.push(stmt);
        } else {
          flushVars();
          pendingVars.push(stmt);
        }
        continue;
      }

      if (isControlFlowStatement(stmt)) {
        flushVars();
        if (isOversizedNode(stmt, limits)) {
          flushControlFlow();
          emitLeafNode(stmt, 'control-flow', controlFlowLabel(stmt), ownerSymbol, parentChunkId);
        } else if (canCoalesceStatements(pendingControlFlow, stmt, limits)) {
          pendingControlFlow.push(stmt);
        } else {
          flushControlFlow();
          pendingControlFlow.push(stmt);
        }
        continue;
      }

      if (Node.isReturnStatement(stmt)) {
        flushVars();
        flushControlFlow();
        emitReturnStatement(stmt, ownerSymbol, parentChunkId);
        continue;
      }

      flushVars();
      flushControlFlow();
      emitLeafNode(stmt, 'control-flow', null, ownerSymbol, parentChunkId);
    }

    flushVars();
    flushControlFlow();
  }

  function emitReturnStatement(
    ret: ReturnStatement,
    ownerSymbol: string | null,
    parentChunkId: string,
  ): void {
    const expr = ret.getExpression();
    const unwrapped = expr ? unwrapExpression(expr) : undefined;
    const isJsx =
      unwrapped !== undefined &&
      (Node.isJsxElement(unwrapped) ||
        Node.isJsxSelfClosingElement(unwrapped) ||
        Node.isJsxFragment(unwrapped));

    if (!isJsx) {
      emitLeafNode(ret, 'control-flow', 'return', ownerSymbol, parentChunkId);
      return;
    }

    if (!isOversizedNode(ret, limits)) {
      const kind: SourceChunkKind = isInteractiveJsx(unwrapped)
        ? 'jsx-action-block'
        : 'jsx-section';
      emitLeafNode(ret, kind, jsxLabel(unwrapped), ownerSymbol, parentChunkId);
      return;
    }

    // Oversized JSX return: decompose along deterministic JSX child boundaries.
    decomposeJsxTree(unwrapped, ownerSymbol, parentChunkId);
  }

  function decomposeJsxTree(
    node: MorphNode,
    ownerSymbol: string | null,
    parentChunkId: string,
  ): void {
    const children = meaningfulJsxChildren(node);
    if (children.length === 0) {
      const kind: SourceChunkKind = isInteractiveJsx(node) ? 'jsx-action-block' : 'jsx-section';
      emitLeafNode(node, kind, jsxLabel(node), ownerSymbol, parentChunkId);
      return;
    }

    // Preserve interactive or conditional-wrapper opening tags (e.g., `<form onSubmit={...}>`,
    // `<fieldset disabled={!actions.canEdit || busy}>`) before descending into JSX children,
    // ensuring zero line loss and zero overlap.
    if (Node.isJsxElement(node)) {
      const opening = node.getOpeningElement();
      const firstChild = children[0]!;
      const openSpan = nodeSpan(opening);
      const firstChildSpan = nodeSpan(firstChild);
      const interactiveOpen = hasDirectInteractiveAttr(opening);
      const conditionalOpen = !interactiveOpen && hasDirectConditionalWrapperAttr(opening);
      if ((interactiveOpen || conditionalOpen) && openSpan.endLine < firstChildSpan.startLine) {
        emitLeafNode(
          opening,
          interactiveOpen ? 'jsx-action-block' : 'jsx-section',
          jsxLabel(node),
          ownerSymbol,
          parentChunkId,
        );
      }
    }

    let group: JsxChild[] = [];
    let groupKind: 'jsx-action-block' | 'jsx-section' | null = null;

    const flushGroup = (): void => {
      if (group.length === 0 || !groupKind) return;
      emitJsxChildGroup(group, groupKind, ownerSymbol, parentChunkId);
      group = [];
      groupKind = null;
    };

    for (const child of children) {
      if (isOversizedNode(child, limits)) {
        flushGroup();
        if (tryDecomposeOversizedJsxConditional(child, ownerSymbol, parentChunkId)) {
          continue;
        }
        const innerContainer = unwrapOversizedJsxContainer(child);
        if (innerContainer && meaningfulJsxChildren(innerContainer).length > 0) {
          decomposeJsxTree(innerContainer, ownerSymbol, parentChunkId);
        } else {
          const kind: SourceChunkKind = isInteractiveJsx(child)
            ? 'jsx-action-block'
            : 'jsx-section';
          emitLeafNode(child, kind, jsxLabel(child), ownerSymbol, parentChunkId);
        }
        continue;
      }

      const childKind: 'jsx-action-block' | 'jsx-section' = isInteractiveJsx(child)
        ? 'jsx-action-block'
        : 'jsx-section';

      if (
        group.length > 0 &&
        groupKind === childKind &&
        canCoalesceNodes(group, child, limits)
      ) {
        group.push(child);
      } else {
        flushGroup();
        group = [child];
        groupKind = childKind;
      }
    }

    flushGroup();
  }

  function tryDecomposeOversizedJsxConditional(
    child: JsxChild,
    ownerSymbol: string | null,
    parentChunkId: string,
  ): boolean {
    if (!Node.isJsxExpression(child)) return false;
    const rawExpr = child.getExpression();
    if (!rawExpr) return false;
    const unwrapped = unwrapExpression(rawExpr);
    if (!Node.isConditionalExpression(unwrapped)) return false;

    const outerSpan = nodeSpan(child);
    const whenTrue = unwrapExpression(unwrapped.getWhenTrue());
    const whenFalse = unwrapExpression(unwrapped.getWhenFalse());

    const branches: Expression[] = [];
    if (!isTrivialConditionalBranch(whenTrue)) branches.push(whenTrue);
    if (!isTrivialConditionalBranch(whenFalse)) branches.push(whenFalse);
    if (branches.length === 0) return false;

    const branchSpans = branches.map((branch) => nodeSpan(branch));
    // Every substantive branch must start strictly after the conditional's opening line,
    // and multiple branches must occupy strictly disjoint lines so zero overlap occurs.
    if (branchSpans[0]!.startLine <= outerSpan.startLine) return false;
    for (let i = 1; i < branchSpans.length; i += 1) {
      if (branchSpans[i]!.startLine <= branchSpans[i - 1]!.endLine) return false;
    }

    const headerEndLine = branchSpans[0]!.startLine - 1;
    const headerSpan: SourceChunkSpan = {
      startLine: outerSpan.startLine,
      startColumn: outerSpan.startColumn,
      endLine: headerEndLine,
      endColumn: lineLength(headerEndLine),
    };
    if (isSpanOversized(headerSpan, limits)) return false;

    const header = pushDraft({
      kind: 'control-flow',
      symbolName: jsxLabel(child),
      enclosingSymbol: ownerSymbol,
      span: headerSpan,
      parentChunkId,
      completeness: 'decomposed-header',
      oversized: true,
      originalSpan: outerSpan,
    });

    for (const branch of branches) {
      if (
        isOversizedNode(branch, limits) &&
        (Node.isJsxElement(branch) || Node.isJsxFragment(branch)) &&
        meaningfulJsxChildren(branch).length > 0
      ) {
        decomposeJsxTree(branch, ownerSymbol, header.id);
      } else {
        const branchKind: SourceChunkKind = isInteractiveJsx(branch)
          ? 'jsx-action-block'
          : 'jsx-section';
        emitLeafNode(branch, branchKind, jsxLabel(branch), ownerSymbol, header.id);
      }
    }

    return true;
  }

  function emitJsxChildGroup(
    nodes: readonly JsxChild[],
    kind: 'jsx-action-block' | 'jsx-section',
    ownerSymbol: string | null,
    parentChunkId: string,
  ): void {
    const first = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    const span = combinedSpan(first, last);
    const label = nodes.length === 1 ? jsxLabel(first) : jsxGroupLabel(nodes, kind);
    const oversized = isSpanOversized(span, limits);
    pushDraft({
      kind,
      symbolName: label,
      enclosingSymbol: ownerSymbol,
      span,
      parentChunkId,
      completeness: oversized ? 'truncated-oversized' : 'complete',
      oversized,
      ...(oversized ? { originalSpan: span } : {}),
    });
  }

  function emitStatementGroup(
    stmts: readonly Statement[],
    kind: SourceChunkKind,
    enclosingSymbol: string | null,
    parentChunkId: string | null,
  ): void {
    if (stmts.length === 1) {
      const only = stmts[0]!;
      const name = statementSymbolName(only);
      emitLeafNode(only, kind, name, enclosingSymbol, parentChunkId);
      return;
    }
    const first = stmts[0]!;
    const last = stmts[stmts.length - 1]!;
    const span = combinedSpan(first, last);
    const names = stmts
      .map((s) => statementSymbolName(s))
      .filter((n): n is string => Boolean(n));
    const symbolName =
      names.length === 1
        ? names[0]!
        : names.length > 1
          ? `${names[0]}..${names[names.length - 1]}`
          : null;
    const oversized = isSpanOversized(span, limits);
    pushDraft({
      kind,
      symbolName,
      enclosingSymbol,
      span,
      parentChunkId,
      completeness: oversized ? 'truncated-oversized' : 'complete',
      oversized,
      ...(oversized ? { originalSpan: span } : {}),
    });
  }

  function emitLeafNode(
    node: MorphNode,
    kind: SourceChunkKind,
    symbolName: string | null,
    enclosingSymbol: string | null,
    parentChunkId: string | null,
  ): InternalChunkDraft {
    const span = nodeSpan(node);
    const oversized = isSpanOversized(span, limits);
    return pushDraft({
      kind,
      symbolName,
      enclosingSymbol,
      span,
      parentChunkId,
      completeness: oversized ? 'truncated-oversized' : 'complete',
      oversized,
      ...(oversized ? { originalSpan: span } : {}),
      structureAnchor: node,
    });
  }

  function pushDraft(input: {
    kind: SourceChunkKind;
    symbolName: string | null;
    enclosingSymbol: string | null;
    span: SourceChunkSpan;
    parentChunkId: string | null;
    completeness: SourceChunkCompleteness;
    oversized: boolean;
    originalSpan?: SourceChunkSpan;
    structureAnchor?: MorphNode;
  }): InternalChunkDraft {
    let id = buildChunkId(
      file,
      input.kind,
      input.symbolName,
      input.enclosingSymbol,
      input.span,
    );
    if (emittedIds.has(id)) {
      let suffix = 2;
      while (emittedIds.has(`${id}#${suffix}`)) suffix += 1;
      id = `${id}#${suffix}`;
    }
    emittedIds.add(id);

    const graphNodeIds = new Set<string>();
    if (input.structureAnchor) {
      const anchorPos = sourceFile.getLineAndColumnAtPos(input.structureAnchor.getStart(false));
      const matched = structureByStart.get(`${anchorPos.line}:${anchorPos.column}`);
      if (matched) graphNodeIds.add(matched.id);
      if (Node.isVariableStatement(input.structureAnchor)) {
        for (const decl of input.structureAnchor.getDeclarations()) {
          const declPos = sourceFile.getLineAndColumnAtPos(decl.getStart(false));
          const declMatch = structureByStart.get(`${declPos.line}:${declPos.column}`);
          if (declMatch) graphNodeIds.add(declMatch.id);
          const init = decl.getInitializer();
          if (init) {
            const initPos = sourceFile.getLineAndColumnAtPos(init.getStart(false));
            const initMatch = structureByStart.get(`${initPos.line}:${initPos.column}`);
            if (initMatch) graphNodeIds.add(initMatch.id);
          }
        }
      }
    }

    const draft: InternalChunkDraft = {
      id,
      file,
      kind: input.kind,
      symbolName: input.symbolName,
      enclosingSymbol: input.enclosingSymbol,
      span: input.span,
      graphNodeIds,
      parentChunkId: input.parentChunkId,
      childChunkIds: [],
      completeness: input.completeness,
      oversized: input.oversized,
      ...(input.originalSpan ? { originalSpan: input.originalSpan } : {}),
    };
    drafts.push(draft);

    if (input.parentChunkId) {
      const parent = drafts.find((d) => d.id === input.parentChunkId);
      if (parent && !parent.childChunkIds.includes(id)) {
        parent.childChunkIds.push(id);
      }
    }
    return draft;
  }

  function classifyFunctionKind(
    fn: MorphNode,
    name: string,
    enclosingSymbol: string | null,
  ): SourceChunkKind {
    const startPos = sourceFile.getLineAndColumnAtPos(fn.getStart(false));
    const matched = structureByStart.get(`${startPos.line}:${startPos.column}`);
    if (matched?.kind === 'REACT_COMPONENT') return 'component';
    if (matched?.kind === 'REACT_HOOK') return 'hook';
    if (HOOK_NAME.test(name)) return 'hook';
    if (COMPONENT_NAME.test(name) && containsJsx(fn)) return 'component';
    if (enclosingSymbol && HANDLER_NAME.test(name)) return 'handler';
    return 'function';
  }

  function classifyVariableStatement(
    stmt: VariableStatement,
    enclosingSymbol: string | null,
  ): {
    kind: SourceChunkKind;
    symbolName: string | null;
    functionLike?: ArrowFunction | FunctionExpression;
  } {
    const decls = stmt.getDeclarations();
    const first = decls[0];
    if (!first) return { kind: 'variable', symbolName: null };
    const name = declarationName(first);
    const init = first.getInitializer();
    if (!init) return { kind: 'variable', symbolName: name };
    const unwrapped = unwrapExpression(init);

    if (Node.isArrowFunction(unwrapped) || Node.isFunctionExpression(unwrapped)) {
      const fnKind = classifyFunctionKind(first, name ?? '', enclosingSymbol);
      return { kind: fnKind, symbolName: name, functionLike: unwrapped };
    }

    if (Node.isCallExpression(unwrapped)) {
      const calleeName = extractCalleeLeafName(unwrapped);
      if (calleeName && QUERY_HOOK_NAMES.has(calleeName)) {
        return { kind: 'query-config', symbolName: name };
      }
      if (calleeName && MUTATION_HOOK_NAMES.has(calleeName)) {
        return { kind: 'mutation-config', symbolName: name };
      }
      if (calleeName && CALLBACK_HOOK_NAMES.has(calleeName)) {
        return { kind: 'callback', symbolName: name };
      }
      if (calleeName === 'create' && name && HOOK_NAME.test(name)) {
        return { kind: 'hook', symbolName: name };
      }
      if (isValidationSchemaExpression(unwrapped)) {
        return { kind: 'validation-schema', symbolName: name };
      }
      if (
        calleeName === 'handleSubmit' ||
        (enclosingSymbol !== null && name !== null && HANDLER_NAME.test(name))
      ) {
        return { kind: 'handler', symbolName: name };
      }
    }

    return { kind: 'variable', symbolName: name };
  }

  function isSimplePreambleStatement(stmt: Statement): boolean {
    if (Node.isVariableStatement(stmt)) {
      const classified = classifyVariableStatement(stmt, 'preamble');
      if (classified.kind !== 'variable' || classified.functionLike) return false;
      const span = nodeSpan(stmt);
      return span.endLine - span.startLine + 1 <= 2;
    }
    if (Node.isExpressionStatement(stmt)) {
      const kind = classifyExpressionStatement(stmt);
      if (kind !== 'variable') return false;
      const span = nodeSpan(stmt);
      return span.endLine - span.startLine + 1 <= 2;
    }
    return false;
  }

  function nodeSpan(node: MorphNode): SourceChunkSpan {
    const startOffset = node.getStart(false);
    const endOffset = Math.max(startOffset, node.getEnd() - 1);
    const start = sourceFile.getLineAndColumnAtPos(startOffset);
    const end = sourceFile.getLineAndColumnAtPos(endOffset);
    return {
      startLine: start.line,
      startColumn: start.column,
      endLine: end.line,
      endColumn: end.column,
    };
  }

  function combinedSpan(first: MorphNode, last: MorphNode): SourceChunkSpan {
    const a = nodeSpan(first);
    const b = nodeSpan(last);
    return {
      startLine: a.startLine,
      startColumn: a.startColumn,
      endLine: b.endLine,
      endColumn: b.endColumn,
    };
  }

  function lineLength(line1Based: number): number {
    const text = normalizedLines[line1Based - 1] ?? '';
    return Math.max(1, text.length);
  }

  function isOversizedNode(node: MorphNode, lim: Limits): boolean {
    return isSpanOversized(nodeSpan(node), lim);
  }

  function isSpanOversized(span: SourceChunkSpan, lim: Limits): boolean {
    const lineCount = span.endLine - span.startLine + 1;
    if (lineCount > lim.maxLines) return true;
    const charCount = spanCharCount(span);
    return charCount > lim.maxChars;
  }

  function spanCharCount(span: SourceChunkSpan): number {
    if (span.startLine === span.endLine) {
      const line = normalizedLines[span.startLine - 1] ?? '';
      return line.slice(Math.max(0, span.startColumn - 1), span.endColumn).length;
    }
    let total = 0;
    for (let ln = span.startLine; ln <= span.endLine; ln += 1) {
      const line = normalizedLines[ln - 1] ?? '';
      if (ln === span.startLine) {
        total += line.slice(Math.max(0, span.startColumn - 1)).length + 1;
      } else if (ln === span.endLine) {
        total += line.slice(0, span.endColumn).length;
      } else {
        total += line.length + 1;
      }
    }
    return total;
  }

  function canCoalesceStatements(
    group: readonly Statement[],
    next: Statement,
    lim: Limits,
  ): boolean {
    if (group.length === 0) return true;
    const prev = group[group.length - 1]!;
    const prevSpan = nodeSpan(prev);
    const nextSpan = nodeSpan(next);
    // Do not bridge large gaps across unrelated sections.
    if (nextSpan.startLine - prevSpan.endLine > 2) return false;
    const merged = combinedSpan(group[0]!, next);
    const mergedLines = merged.endLine - merged.startLine + 1;
    if (mergedLines > Math.min(lim.maxLines, DEFAULT_GROUP_TARGET_LINES)) return false;
    return spanCharCount(merged) <= Math.min(lim.maxChars, DEFAULT_GROUP_TARGET_CHARS);
  }

  function canCoalesceNodes(
    group: readonly JsxChild[],
    next: JsxChild,
    lim: Limits,
  ): boolean {
    if (group.length === 0) return true;
    const prev = group[group.length - 1]!;
    const prevSpan = nodeSpan(prev);
    const nextSpan = nodeSpan(next);
    if (nextSpan.startLine - prevSpan.endLine > 2) return false;
    const merged = combinedSpan(group[0]!, next);
    const mergedLines = merged.endLine - merged.startLine + 1;
    if (mergedLines > lim.maxLines) return false;
    return spanCharCount(merged) <= lim.maxChars;
  }
}

/**
 * Extracts AST chunk descriptors across all scanned frontend files using the existing
 * in-memory `openFrontendProject` pipeline (no emit, no execute, single file-read pass).
 */
export function extractAstChunksFromProject(
  options: AnalyzeOptions & { chunkOptions?: AstChunkExtractionOptions },
): ProjectAstChunksResult {
  const { project, files, fileHashesByPath } = openFrontendProject(options);
  const scanned = project
    .getSourceFiles()
    .filter((sourceFile) => isScannedFile(sourceFile, files))
    .flatMap((sourceFile) => {
      const file = safeRelativePath(options.projectRoot, sourceFile.getFilePath());
      return file ? [{ sourceFile, file }] : [];
    })
    .sort((left, right) => left.file.localeCompare(right.file));

  const fileHashes: Record<string, string> = {};
  const descriptors: AstChunkDescriptor[] = [];

  for (const entry of scanned) {
    const hash = fileHashesByPath.get(path.resolve(entry.sourceFile.getFilePath()));
    if (hash) fileHashes[entry.file] = hash;
    descriptors.push(
      ...extractAstChunksFromSourceFile(entry.sourceFile, entry.file, options.chunkOptions),
    );
  }

  descriptors.sort(compareChunkDescriptors);

  return {
    schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
    descriptors,
    fileHashes,
    filesAnalyzed: scanned.length,
  };
}

export function compareChunkDescriptors(
  left: Pick<AstChunkDescriptor, 'file' | 'span' | 'kind' | 'id'>,
  right: Pick<AstChunkDescriptor, 'file' | 'span' | 'kind' | 'id'>,
): number {
  return (
    left.file.localeCompare(right.file) ||
    left.span.startLine - right.span.startLine ||
    left.span.startColumn - right.span.startColumn ||
    left.span.endLine - right.span.endLine ||
    left.span.endColumn - right.span.endColumn ||
    left.kind.localeCompare(right.kind) ||
    left.id.localeCompare(right.id)
  );
}

function attachStructureNodes(
  drafts: readonly InternalChunkDraft[],
  structureNodes: readonly StructureNode[],
): void {
  const leafDrafts = drafts.filter((d) => d.completeness !== 'decomposed-header');
  for (const node of structureNodes) {
    // Find the tightest leaf chunk enclosing the structure node's exact (line, column) start.
    let best: InternalChunkDraft | null = null;
    let bestSpanSize = Number.POSITIVE_INFINITY;
    for (const draft of leafDrafts) {
      if (!spanContainsPosition(draft.span, node.line, node.column)) continue;
      const lineSpan = draft.span.endLine - draft.span.startLine;
      const colSpan =
        lineSpan === 0 ? draft.span.endColumn - draft.span.startColumn : lineSpan * 100_000;
      if (colSpan < bestSpanSize) {
        best = draft;
        bestSpanSize = colSpan;
      }
    }
    if (best) best.graphNodeIds.add(node.id);
  }
}

function spanContainsPosition(span: SourceChunkSpan, line: number, column: number): boolean {
  if (line < span.startLine || line > span.endLine) return false;
  if (line === span.startLine && column < span.startColumn) return false;
  if (line === span.endLine && column > span.endColumn) return false;
  return true;
}

function isSkippableTopLevel(stmt: Statement): boolean {
  return (
    Node.isImportDeclaration(stmt) ||
    Node.isExportDeclaration(stmt) ||
    Node.isExportAssignment(stmt) ||
    Node.isInterfaceDeclaration(stmt) ||
    Node.isTypeAliasDeclaration(stmt) ||
    Node.isEmptyStatement(stmt)
  );
}

function isControlFlowStatement(stmt: Statement): boolean {
  return (
    Node.isIfStatement(stmt) ||
    Node.isSwitchStatement(stmt) ||
    Node.isTryStatement(stmt) ||
    Node.isForStatement(stmt) ||
    Node.isForOfStatement(stmt) ||
    Node.isForInStatement(stmt) ||
    Node.isWhileStatement(stmt) ||
    Node.isDoStatement(stmt)
  );
}

function controlFlowLabel(stmt: Statement): string {
  if (Node.isIfStatement(stmt)) return 'if';
  if (Node.isSwitchStatement(stmt)) return 'switch';
  if (Node.isTryStatement(stmt)) return 'try';
  return 'loop';
}

function classifyExpressionStatement(stmt: Statement): SourceChunkKind {
  if (!Node.isExpressionStatement(stmt)) return 'variable';
  const expr = unwrapExpression(stmt.getExpression());
  if (!Node.isCallExpression(expr)) return 'variable';
  const callee = extractCalleeLeafName(expr);
  if (callee && EFFECT_HOOK_NAMES.has(callee)) return 'effect';
  if (callee && QUERY_HOOK_NAMES.has(callee)) return 'query-config';
  if (callee && MUTATION_HOOK_NAMES.has(callee)) return 'mutation-config';
  if (callee && CALLBACK_HOOK_NAMES.has(callee)) return 'callback';
  return 'variable';
}

function extractCalleeLeafName(call: CallExpression): string | null {
  const expr = unwrapExpression(call.getExpression());
  if (Node.isIdentifier(expr)) return expr.getText();
  if (Node.isPropertyAccessExpression(expr)) return expr.getName();
  return null;
}

function extractCallTargetName(expr: Expression): string | null {
  const unwrapped = unwrapExpression(expr);
  if (Node.isCallExpression(unwrapped)) return extractCalleeLeafName(unwrapped);
  return null;
}

function isValidationSchemaExpression(expr: Expression): boolean {
  let current: Expression = unwrapExpression(expr);
  let sawValidationMethod = false;
  for (let depth = 0; depth < 24; depth += 1) {
    if (Node.isCallExpression(current)) {
      const callee = unwrapExpression(current.getExpression());
      if (Node.isPropertyAccessExpression(callee)) {
        const methodName = callee.getName();
        if (VALIDATION_METHOD_NAMES.has(methodName)) sawValidationMethod = true;
        current = unwrapExpression(callee.getExpression());
        continue;
      }
      if (Node.isIdentifier(callee)) {
        return VALIDATION_ROOT_NAMES.has(callee.getText()) && sawValidationMethod;
      }
      return false;
    }
    if (Node.isPropertyAccessExpression(current)) {
      if (VALIDATION_METHOD_NAMES.has(current.getName())) sawValidationMethod = true;
      current = unwrapExpression(current.getExpression());
      continue;
    }
    if (Node.isIdentifier(current)) {
      return VALIDATION_ROOT_NAMES.has(current.getText()) && sawValidationMethod;
    }
    return false;
  }
  return false;
}

function declarationName(decl: VariableDeclaration): string | null {
  const nameNode = decl.getNameNode();
  if (Node.isIdentifier(nameNode)) return nameNode.getText();
  // For destructuring patterns, extract bound identifier names only so default-value
  // string literals (potentially containing sensitive values) are never copied into descriptors.
  if (Node.isObjectBindingPattern(nameNode) || Node.isArrayBindingPattern(nameNode)) {
    const names: string[] = [];
    for (const el of nameNode.getElements()) {
      if (Node.isBindingElement(el)) {
        const inner = el.getNameNode();
        if (Node.isIdentifier(inner)) names.push(inner.getText());
      }
    }
    if (names.length === 0) return null;
    const joined = names.slice(0, 4).join(', ');
    const summary = Node.isArrayBindingPattern(nameNode) ? `[${joined}]` : `{${joined}}`;
    return summary.length <= 48 ? summary : summary.slice(0, 48);
  }
  return null;
}

function statementSymbolName(stmt: Statement): string | null {
  if (Node.isVariableStatement(stmt)) {
    const first = stmt.getDeclarations()[0];
    return first ? declarationName(first) : null;
  }
  if (Node.isFunctionDeclaration(stmt)) return stmt.getName() ?? null;
  if (Node.isExpressionStatement(stmt)) return extractCallTargetName(stmt.getExpression());
  if (isControlFlowStatement(stmt)) return controlFlowLabel(stmt);
  return null;
}

function containsJsx(node: MorphNode): boolean {
  return (
    node.getDescendantsOfKind(SyntaxKind.JsxElement).length > 0 ||
    node.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement).length > 0 ||
    node.getDescendantsOfKind(SyntaxKind.JsxFragment).length > 0
  );
}

function hasDirectInteractiveAttr(node: MorphNode): boolean {
  if (!Node.isJsxOpeningElement(node) && !Node.isJsxSelfClosingElement(node)) return false;
  for (const attr of node.getAttributes()) {
    if (Node.isJsxAttribute(attr) && INTERACTIVE_JSX_ATTRS.has(attr.getNameNode().getText())) {
      return true;
    }
  }
  return false;
}

function hasDirectConditionalWrapperAttr(node: MorphNode): boolean {
  if (!Node.isJsxOpeningElement(node) && !Node.isJsxSelfClosingElement(node)) return false;
  for (const attr of node.getAttributes()) {
    if (
      Node.isJsxAttribute(attr) &&
      CONDITIONAL_WRAPPER_JSX_ATTRS.has(attr.getNameNode().getText())
    ) {
      return true;
    }
  }
  return false;
}

function isTrivialConditionalBranch(expr: Expression): boolean {
  const kind = expr.getKind();
  if (
    kind === SyntaxKind.NullKeyword ||
    kind === SyntaxKind.FalseKeyword ||
    kind === SyntaxKind.TrueKeyword ||
    kind === SyntaxKind.UndefinedKeyword
  ) {
    return true;
  }
  if (Node.isIdentifier(expr) && expr.getText() === 'undefined') return true;
  if (Node.isStringLiteral(expr) && expr.getLiteralValue() === '') return true;
  return false;
}

function isInteractiveJsx(node: MorphNode): boolean {
  if (Node.isJsxElement(node)) {
    const tag = node.getOpeningElement().getTagNameNode().getText();
    if (INTERACTIVE_JSX_TAGS.has(tag)) return true;
    for (const attr of node.getOpeningElement().getAttributes()) {
      if (Node.isJsxAttribute(attr) && INTERACTIVE_JSX_ATTRS.has(attr.getNameNode().getText())) {
        return true;
      }
    }
  } else if (Node.isJsxSelfClosingElement(node)) {
    const tag = node.getTagNameNode().getText();
    if (INTERACTIVE_JSX_TAGS.has(tag)) return true;
    for (const attr of node.getAttributes()) {
      if (Node.isJsxAttribute(attr) && INTERACTIVE_JSX_ATTRS.has(attr.getNameNode().getText())) {
        return true;
      }
    }
  }

  for (const attr of node.getDescendantsOfKind(SyntaxKind.JsxAttribute)) {
    if (INTERACTIVE_JSX_ATTRS.has(attr.getNameNode().getText())) return true;
  }
  for (const open of node.getDescendantsOfKind(SyntaxKind.JsxOpeningElement)) {
    if (INTERACTIVE_JSX_TAGS.has(open.getTagNameNode().getText())) return true;
  }
  for (const selfClosing of node.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement)) {
    if (INTERACTIVE_JSX_TAGS.has(selfClosing.getTagNameNode().getText())) return true;
  }
  return false;
}

function meaningfulJsxChildren(node: MorphNode): JsxChild[] {
  let children: JsxChild[] = [];
  if (Node.isJsxElement(node)) {
    children = node.getJsxChildren();
  } else if (Node.isJsxFragment(node)) {
    children = node.getJsxChildren();
  }
  return children.filter((child) => {
    if (Node.isJsxText(child)) return child.getText().trim().length > 0;
    return true;
  });
}

function unwrapOversizedJsxContainer(child: JsxChild): MorphNode | null {
  if (Node.isJsxElement(child) || Node.isJsxFragment(child)) return child;
  if (Node.isJsxExpression(child)) {
    const expr = child.getExpression();
    if (!expr) return null;
    const unwrapped = unwrapExpression(expr);
    if (Node.isJsxElement(unwrapped) || Node.isJsxFragment(unwrapped)) return unwrapped;
    // Note: Do not unwrap ConditionalExpression into only one branch, as that would
    // silently omit the alternate branch. Binary `cond && <Jsx>` has a single JSX branch.
    if (Node.isBinaryExpression(unwrapped)) {
      const right = unwrapExpression(unwrapped.getRight());
      if (Node.isJsxElement(right) || Node.isJsxFragment(right)) return right;
    }
  }
  return null;
}

function jsxLabel(node: MorphNode): string {
  if (Node.isJsxElement(node)) return `<${node.getOpeningElement().getTagNameNode().getText()}>`;
  if (Node.isJsxSelfClosingElement(node)) return `<${node.getTagNameNode().getText()}>`;
  if (Node.isJsxFragment(node)) return '<>';
  if (Node.isJsxExpression(node)) {
    const expr = node.getExpression();
    if (expr) {
      const unwrapped = unwrapExpression(expr);
      if (Node.isConditionalExpression(unwrapped)) {
        const cond = safeExpressionSummary(unwrapped.getCondition());
        return cond ? `{${cond} ? ...}` : '{conditional}';
      }
      if (Node.isBinaryExpression(unwrapped)) {
        const left = safeExpressionSummary(unwrapped.getLeft());
        return left ? `{${left} && ...}` : '{conditional}';
      }
      if (Node.isCallExpression(unwrapped)) {
        const callee = extractCalleeLeafName(unwrapped);
        return callee ? `{.${callee}(...)}` : '{call}';
      }
    }
    return '{jsx}';
  }
  return 'jsx';
}

/**
 * Produces a short, syntax-only summary of a condition expression using identifiers,
 * property chains, and operators while redacting string/template literal contents so
 * chunk descriptors and IDs never expose raw sensitive literal values.
 */
function safeExpressionSummary(expr: Expression, depth = 0): string | null {
  if (depth > 4) return null;
  const unwrapped = unwrapExpression(expr);
  if (Node.isIdentifier(unwrapped)) return unwrapped.getText();
  if (Node.isPropertyAccessExpression(unwrapped)) {
    const left = safeExpressionSummary(unwrapped.getExpression(), depth + 1);
    const summary = left ? `${left}.${unwrapped.getName()}` : unwrapped.getName();
    return summary.length <= 36 ? summary : null;
  }
  if (Node.isPrefixUnaryExpression(unwrapped)) {
    const op = unwrapped.getOperatorToken() === SyntaxKind.ExclamationToken ? '!' : '';
    const inner = safeExpressionSummary(unwrapped.getOperand(), depth + 1);
    if (!op || !inner) return null;
    const summary = `${op}${inner}`;
    return summary.length <= 36 ? summary : null;
  }
  if (Node.isBinaryExpression(unwrapped)) {
    const op = unwrapped.getOperatorToken().getText();
    const left = safeExpressionSummary(unwrapped.getLeft(), depth + 1);
    const right = safeExpressionSummary(unwrapped.getRight(), depth + 1);
    if (left && right) {
      const summary = `${left} ${op} ${right}`;
      return summary.length <= 36 ? summary : left;
    }
    return left ?? right;
  }
  if (
    Node.isStringLiteral(unwrapped) ||
    Node.isNoSubstitutionTemplateLiteral(unwrapped) ||
    Node.isTemplateExpression(unwrapped)
  ) {
    return '""';
  }
  if (Node.isNumericLiteral(unwrapped)) return unwrapped.getText();
  if (
    unwrapped.getKind() === SyntaxKind.TrueKeyword ||
    unwrapped.getKind() === SyntaxKind.FalseKeyword ||
    unwrapped.getKind() === SyntaxKind.NullKeyword
  ) {
    return unwrapped.getText();
  }
  if (Node.isCallExpression(unwrapped)) {
    const callee = extractCalleeLeafName(unwrapped);
    return callee ? `${callee}()` : null;
  }
  return null;
}

function jsxGroupLabel(
  nodes: readonly JsxChild[],
  kind: 'jsx-action-block' | 'jsx-section',
): string {
  const first = jsxLabel(nodes[0]!);
  const last = jsxLabel(nodes[nodes.length - 1]!);
  return first === last ? `${kind}:${first}` : `${first}..${last}`;
}
