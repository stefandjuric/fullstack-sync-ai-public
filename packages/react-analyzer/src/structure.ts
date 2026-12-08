import path from 'node:path';
import {
  Node,
  SyntaxKind,
  type ArrowFunction,
  type BindingElement,
  type CallExpression,
  type ExportDeclaration,
  type Expression,
  type FunctionDeclaration,
  type FunctionExpression,
  type Identifier,
  type MethodDeclaration,
  type ImportDeclaration,
  type Node as MorphNode,
  type ObjectLiteralExpression,
  type ParameterDeclaration,
  type PropertyAccessExpression,
  type SourceFile,
  type Symbol,
  type VariableDeclaration,
} from 'ts-morph';
import { unwrapExpression } from './bindings.js';
import {
  compareChunkDescriptors,
  extractAstChunksFromSourceFile,
  type AstChunkDescriptor,
  type AstChunkExtractionOptions,
} from './chunks.js';
import { isScannedFile, openFrontendProject, safeRelativePath } from './project.js';
import type { AnalyzeOptions } from './types.js';

/**
 * Structural dependencies that the TypeScript AST can prove.
 *
 * A function reference is not a call. `queryFn: getArticles` records
 * `REFERENCES`. `getArticles()` records `CALLS`, or `USES_HOOK` when the
 * resolved declaration is a hook. `service.load()` records `CALLS` when the
 * property symbol resolves to one object-literal method. JSX records `RENDERS`.
 * Imports record `IMPORTS`. A represented function, hook, or component that
 * sits inside another represented declaration records `ENCLOSED_BY` from the
 * inner declaration to the nearest owner. That edge is lexical containment,
 * not a call, and it does not mean the inner declaration runs. A declaration
 * with no enclosing function, hook, or component is not attached to its
 * module.
 *
 * A named binding of Zustand's imported `create` is a hook. Calling that
 * binding records `USES_HOOK`. A direct selector such as
 * `useAuth((state) => state.login)` records `REFERENCES` to the matching
 * store action. It does not record `CALLS`, and it does not mean the action
 * runs. A named `useCallback` argument is the callback function. The
 * `useCallback(...)` call itself is registration, not a call of that
 * function. A diagnostic classification records why a call or JSX tag did
 * not become an edge. It keeps the original reason and detail, and it does
 * not add or remove an edge. Nothing in this pass executes source or reads
 * the network.
 */
export const STRUCTURE_NODE_KINDS = [
  'MODULE',
  'FUNCTION',
  'REACT_HOOK',
  'REACT_COMPONENT',
] as const;

export type StructureNodeKind = (typeof STRUCTURE_NODE_KINDS)[number];

export const STRUCTURE_EDGE_TYPES = [
  'CALLS',
  'REFERENCES',
  'IMPORTS',
  'USES_HOOK',
  'RENDERS',
  'ENCLOSED_BY',
] as const;

export type StructureEdgeType = (typeof STRUCTURE_EDGE_TYPES)[number];

export const STRUCTURE_DIAGNOSTIC_REASONS = [
  'unresolved-import',
  'unresolved-symbol',
  'unresolved-callee',
  'dynamic-call',
  'unresolved-jsx',
  'ambiguous-symbol',
] as const;

export type StructureDiagnosticReason = (typeof STRUCTURE_DIAGNOSTIC_REASONS)[number];

/**
 * Why a structural diagnostic could not become a graph edge.
 *
 * This does not replace `reason` or `detail`. `unknown` means the available
 * symbol evidence was not enough to choose another category.
 */
export const DIAGNOSTIC_CLASSIFICATIONS = [
  'framework-boundary',
  'external-boundary',
  'unsupported-pattern',
  'unresolved-local',
  'unknown',
] as const;

export type DiagnosticClassification = (typeof DIAGNOSTIC_CLASSIFICATIONS)[number];

export type DiagnosticClassificationCounts = Record<DiagnosticClassification, number>;

export interface StructureNode {
  id: string;
  kind: StructureNodeKind;
  name: string;
  file: string;
  line: number;
  column: number;
  /** Exclusive end, from the same positions as `line` and `column`. */
  endLine: number;
  endColumn: number;
}

export interface StructureEdge {
  /**
   * Declaration that is used. For `ENCLOSED_BY`, this is the inner declaration.
   */
  source: string;
  /**
   * Declaration that depends on `source`. For `ENCLOSED_BY`, this is the
   * nearest enclosing function, hook, or component.
   */
  target: string;
  type: StructureEdgeType;
  file: string;
  line: number;
  column: number;
  evidence: string[];
}

export interface StructureDiagnostic {
  file: string;
  line: number;
  column: number;
  reason: StructureDiagnosticReason;
  detail: string;
  classification: DiagnosticClassification;
  /** Sorted evidence for `classification`. It does not replace `detail`. */
  classificationEvidence: string[];
}

export interface StructureAnalysis {
  nodes: StructureNode[];
  edges: StructureEdge[];
  diagnostics: StructureDiagnostic[];
  classificationCounts: DiagnosticClassificationCounts;
  /**
   * SHA-256 hex digests of the exact raw source bytes parsed into this analysis,
   * keyed by project-relative POSIX path.
   */
  fileHashes?: Readonly<Record<string, string>>;
  /**
   * Optional AST-aware chunk descriptors extracted during the same parse pass when
   * `analyzeStructure(options, { includeChunks: true })` is requested.
   */
  chunks?: AstChunkDescriptor[];
}

export interface AnalyzeStructureExtraOptions {
  /** When true, extracts deterministic AST chunk descriptors in the same parse pass. */
  includeChunks?: boolean;
  chunkOptions?: AstChunkExtractionOptions;
}

type FunctionLike = FunctionDeclaration | FunctionExpression | ArrowFunction | MethodDeclaration;

interface Span {
  id: string;
  file: string;
  start: number;
  end: number;
  at: MorphNode;
}

interface DraftEdge {
  source: string;
  target: string;
  type: StructureEdgeType;
  file: string;
  line: number;
  column: number;
  evidence: Set<string>;
}

type Lookup =
  | { kind: 'found'; id: string }
  | { kind: 'ambiguous' }
  | { kind: 'external' }
  | { kind: 'unindexed' }
  | { kind: 'missing' };

const AMBIGUOUS = '\u0000ambiguous';
const HOOK_NAME = /^use[A-Z]/;
const ALIAS_HOPS = 8;

export function analyzeStructure(
  options: AnalyzeOptions,
  extra?: AnalyzeStructureExtraOptions,
): StructureAnalysis {
  const { project, files, fileHashesByPath } = openFrontendProject(options);
  const nodes = new Map<string, StructureNode>();
  const spans: Span[] = [];
  const index = new Map<string, string>();
  const edges = new Map<string, DraftEdge>();
  const diagnostics: StructureDiagnostic[] = [];
  const storeActions = new Map<string, ReadonlyMap<string, string>>();
  const zustandHooks = new Set<string>();

  const scanned = project
    .getSourceFiles()
    .filter((sourceFile) => isScannedFile(sourceFile, files))
    .flatMap((sourceFile) => {
      const file = safeRelativePath(options.projectRoot, sourceFile.getFilePath());
      return file ? [{ sourceFile, file }] : [];
    })
    .sort((left, right) => left.file.localeCompare(right.file));

  const fileHashes: Record<string, string> = {};
  for (const entry of scanned) {
    const hash = fileHashesByPath.get(path.resolve(entry.sourceFile.getFilePath()));
    if (hash) fileHashes[entry.file] = hash;
  }

  for (const entry of scanned) addModule(entry.sourceFile, entry.file);
  for (const entry of scanned) collectFunctions(entry.sourceFile, entry.file);
  for (const entry of scanned) collectZustandStores(entry.sourceFile, entry.file);
  for (const entry of scanned) collectReactCallbacks(entry.sourceFile, entry.file);
  for (const entry of scanned) collectImports(entry.sourceFile, entry.file);
  for (const entry of scanned) collectReexports(entry.sourceFile, entry.file);
  for (const entry of scanned) collectCalls(entry.sourceFile, entry.file);
  for (const entry of scanned) collectJsx(entry.sourceFile, entry.file);
  for (const entry of scanned) collectReferences(entry.sourceFile, entry.file);
  collectOwnership();

  const uniqueDiagnostics = dedupeDiagnostics(diagnostics);
  const sortedNodes = [...nodes.values()].sort((left, right) => left.id.localeCompare(right.id));
  let chunks: AstChunkDescriptor[] | undefined;
  if (extra?.includeChunks) {
    const collected: AstChunkDescriptor[] = [];
    for (const entry of scanned) {
      collected.push(
        ...extractAstChunksFromSourceFile(entry.sourceFile, entry.file, {
          ...extra.chunkOptions,
          structureNodes: sortedNodes,
        }),
      );
    }
    collected.sort(compareChunkDescriptors);
    chunks = collected;
  }

  return {
    nodes: sortedNodes,
    edges: [...edges.values()]
      .map((edge) => ({
        source: edge.source,
        target: edge.target,
        type: edge.type,
        file: edge.file,
        line: edge.line,
        column: edge.column,
        evidence: [...edge.evidence].sort((left, right) => left.localeCompare(right)),
      }))
      .sort(compareEdges),
    diagnostics: uniqueDiagnostics,
    classificationCounts: countDiagnosticClassifications(uniqueDiagnostics),
    fileHashes,
    ...(chunks ? { chunks } : {}),
  };

  function addModule(sourceFile: SourceFile, file: string): void {
    const end = sourceFile.getLineAndColumnAtPos(sourceFile.getEnd());
    const id = `module:${file}`;
    nodes.set(id, {
      id,
      kind: 'MODULE',
      name: file,
      file,
      line: 1,
      column: 1,
      endLine: end.line,
      endColumn: end.column,
    });
    bindKey(structureKey(sourceFile), id);
  }

  function collectFunctions(sourceFile: SourceFile, file: string): void {
    for (const fn of sourceFile.getDescendantsOfKind(SyntaxKind.FunctionDeclaration)) {
      if (!fn.getBody()) continue;
      const name = fn.getName() ?? (fn.isDefaultExport() ? 'default' : '(anonymous)');
      addFunction(fn, name, file);
    }
    for (const fn of sourceFile.getDescendantsOfKind(SyntaxKind.FunctionExpression)) {
      const name = assignedName(fn);
      if (name) addFunction(fn, name, file);
    }
    for (const fn of sourceFile.getDescendantsOfKind(SyntaxKind.ArrowFunction)) {
      const name = assignedName(fn);
      if (name) addFunction(fn, name, file);
    }
    for (const method of sourceFile.getDescendantsOfKind(SyntaxKind.MethodDeclaration)) {
      if (!Node.isObjectLiteralExpression(method.getParent()) || !method.getBody()) continue;
      const name = staticPropertyName(method.getNameNode());
      if (name) addFunction(method, name, file);
    }
  }

  function addFunction(fn: FunctionLike, name: string, file: string): string {
    const sourceFile = fn.getSourceFile();
    const start = fn.getStart();
    const end = fn.getEnd();
    const startPos = sourceFile.getLineAndColumnAtPos(start);
    const endPos = sourceFile.getLineAndColumnAtPos(end);
    const kind = classifyFunction(name, fn);
    const id = `${prefix(kind)}:${file}:${startPos.line}:${startPos.column}:${name}`;
    if (!nodes.has(id)) {
      nodes.set(id, {
        id,
        kind,
        name,
        file,
        line: startPos.line,
        column: startPos.column,
        endLine: endPos.line,
        endColumn: endPos.column,
      });
      spans.push({ id, file, start, end, at: fn });
    }
    bindNode(fn, id);
    const container = assignedContainer(fn);
    if (container && container !== fn) bindNode(container, id);
    const named =
      Node.isMethodDeclaration(fn) || (container && Node.isPropertyAssignment(container))
        ? Node.isMethodDeclaration(fn)
          ? fn
          : container
        : undefined;
    if (named && (Node.isMethodDeclaration(named) || Node.isPropertyAssignment(named))) {
      const name = named.getNameNode();
      if (Node.isIdentifier(name) || Node.isStringLiteral(name) || Node.isNumericLiteral(name)) {
        bindKey(structureKey(name), id);
      }
    }
    return id;
  }

  function addHookBinding(declaration: VariableDeclaration, name: string, file: string): string {
    const nameNode = declaration.getNameNode();
    const sourceFile = declaration.getSourceFile();
    const start = nameNode.getStart();
    const end = nameNode.getEnd();
    const startPos = sourceFile.getLineAndColumnAtPos(start);
    const endPos = sourceFile.getLineAndColumnAtPos(end);
    const id = `hook:${file}:${startPos.line}:${startPos.column}:${name}`;
    if (!nodes.has(id)) {
      nodes.set(id, {
        id,
        kind: 'REACT_HOOK',
        name,
        file,
        line: startPos.line,
        column: startPos.column,
        endLine: endPos.line,
        endColumn: endPos.column,
      });
      spans.push({ id, file, start, end, at: nameNode });
    }
    bindNode(declaration, id);
    if (Node.isIdentifier(nameNode)) bindNode(nameNode, id);
    return id;
  }

  function collectZustandStores(sourceFile: SourceFile, file: string): void {
    for (const declaration of sourceFile.getDescendantsOfKind(SyntaxKind.VariableDeclaration)) {
      const nameNode = declaration.getNameNode();
      if (!Node.isIdentifier(nameNode)) continue;
      const initializer = declaration.getInitializer();
      if (!initializer) continue;
      const expression = unwrapExpression(initializer);
      if (!Node.isCallExpression(expression)) continue;
      if (!isZustandCreate(unwrapExpression(expression.getExpression()))) continue;
      const id = addHookBinding(declaration, nameNode.getText(), file);
      zustandHooks.add(id);
      const actions = actionsOfStoreFactory(expression);
      if (actions.size > 0) storeActions.set(id, actions);
    }
  }

  function actionsOfStoreFactory(call: CallExpression): Map<string, string> {
    const actions = new Map<string, string>();
    const factory = call.getArguments()[0];
    if (!factory || !Node.isExpression(factory)) return actions;
    const fn = unwrapExpression(factory);
    if (!Node.isArrowFunction(fn) && !Node.isFunctionExpression(fn)) return actions;
    const object = returnedObject(fn);
    if (!object) return actions;
    const ambiguous = new Set<string>();
    for (const property of object.getProperties()) {
      const named = namedFunctionProperty(property);
      if (!named || ambiguous.has(named.name)) continue;
      const existing = actions.get(named.name);
      if (existing && existing !== named.id) {
        actions.delete(named.name);
        ambiguous.add(named.name);
        continue;
      }
      actions.set(named.name, named.id);
    }
    return actions;
  }

  function namedFunctionProperty(property: MorphNode): { name: string; id: string } | undefined {
    if (!Node.isMethodDeclaration(property) && !Node.isPropertyAssignment(property))
      return undefined;
    const name = staticPropertyName(property.getNameNode());
    if (!name || name === '(computed)') return undefined;
    const initializer = Node.isPropertyAssignment(property) ? property.getInitializer() : undefined;
    const target = Node.isMethodDeclaration(property)
      ? property
      : initializer
        ? unwrapExpression(initializer)
        : undefined;
    if (
      !target ||
      (!Node.isMethodDeclaration(target) &&
        !Node.isArrowFunction(target) &&
        !Node.isFunctionExpression(target))
    ) {
      return undefined;
    }
    const bound = index.get(structureKey(target));
    if (!bound || bound === AMBIGUOUS) return undefined;
    const node = nodes.get(bound);
    if (!node || node.name !== name) return undefined;
    return { name, id: bound };
  }

  function collectReactCallbacks(sourceFile: SourceFile, file: string): void {
    for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      if (!isReactUseCallback(unwrapExpression(call.getExpression()))) continue;
      const first = call.getArguments()[0];
      if (!first || !Node.isExpression(first)) continue;
      const fn = unwrapExpression(first);
      if (!Node.isArrowFunction(fn) && !Node.isFunctionExpression(fn)) continue;
      const declaration = assignedContainer(call);
      if (!declaration || !Node.isVariableDeclaration(declaration)) continue;
      const nameNode = declaration.getNameNode();
      if (!Node.isIdentifier(nameNode)) continue;
      const id = addFunction(fn, nameNode.getText(), file);
      bindNode(declaration, id);
    }
  }

  function collectImports(sourceFile: SourceFile, file: string): void {
    for (const declaration of sourceFile.getImportDeclarations()) {
      if (declaration.isTypeOnly()) continue;
      const resolved = resolveModule(declaration, declaration.getModuleSpecifierValue());
      if (!resolved) continue;
      addEdge(`module:${resolved}`, `module:${file}`, 'IMPORTS', declaration, [
        `import ${declaration.getModuleSpecifierValue()}`,
      ]);
      const clause = declaration.getImportClause();
      if (!clause || clause.isTypeOnly()) continue;
      const defaultImport = clause.getDefaultImport();
      if (defaultImport) {
        linkImportedName(defaultImport, declaration.getModuleSpecifierValue(), file, declaration);
      }
      for (const specifier of declaration.getNamedImports()) {
        if (specifier.isTypeOnly()) continue;
        const local = specifier.getAliasNode() ?? specifier.getNameNode();
        if (Node.isIdentifier(local)) {
          linkImportedName(local, declaration.getModuleSpecifierValue(), file, specifier);
        }
      }
    }
  }

  function collectReexports(sourceFile: SourceFile, file: string): void {
    for (const declaration of sourceFile.getExportDeclarations()) {
      if (declaration.isTypeOnly()) continue;
      const specifier = declaration.getModuleSpecifierValue();
      if (!specifier) continue;
      const resolved = resolveModule(declaration, specifier);
      if (!resolved) continue;
      addEdge(`module:${resolved}`, `module:${file}`, 'IMPORTS', declaration, [
        `re-export ${specifier}`,
      ]);
      for (const named of declaration.getNamedExports()) {
        if (named.isTypeOnly()) continue;
        const name = named.getNameNode();
        if (!Node.isIdentifier(name)) continue;
        linkImportedName(name, specifier, file, named, `re-export ${specifier}`);
      }
    }
  }

  function resolveModule(
    declaration: ImportDeclaration | ExportDeclaration,
    specifier: string,
  ): string | undefined {
    const resolved = declaration.getModuleSpecifierSourceFile();
    const relative =
      resolved && isScannedFile(resolved, files)
        ? safeRelativePath(options.projectRoot, resolved.getFilePath())
        : undefined;
    if (relative) return relative;
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      diagnose(
        declaration,
        'unresolved-import',
        `Relative import '${specifier}' does not resolve to a scanned file.`,
      );
    }
    return undefined;
  }

  function linkImportedName(
    identifier: Identifier,
    specifier: string,
    file: string,
    at: MorphNode,
    evidenceLabel = `import ${specifier}`,
  ): void {
    const found = lookupIdentifier(identifier);
    if (found.kind === 'found') {
      const target = nodes.get(found.id);
      const evidence = [evidenceLabel];
      if (target && identifier.getText() !== target.name) {
        evidence.push(`local name ${identifier.getText()}`);
      }
      addEdge(found.id, `module:${file}`, 'IMPORTS', at, evidence);
      return;
    }
    if (found.kind === 'ambiguous') {
      diagnose(
        at,
        'ambiguous-symbol',
        `Symbol '${identifier.getText()}' resolves to more than one scanned declaration.`,
      );
      return;
    }
    if (found.kind === 'missing') {
      diagnose(
        at,
        'unresolved-symbol',
        `Import '${identifier.getText()}' from '${specifier}' does not resolve to a scanned declaration.`,
      );
    }
  }

  function collectCalls(sourceFile: SourceFile, file: string): void {
    for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const callee = unwrapExpression(call.getExpression());
      if (callee.getKind() === SyntaxKind.SuperKeyword) continue;
      if (callee.getKind() === SyntaxKind.ImportKeyword || Node.isElementAccessExpression(callee)) {
        diagnose(call, 'dynamic-call', 'Call target is not a static identifier or property.');
        continue;
      }
      if (Node.isIdentifier(callee) || Node.isPropertyAccessExpression(callee)) {
        const found = lookupExpression(callee);
        if (found.kind === 'found') {
          const target = nodes.get(found.id);
          const position = location(call);
          const evidence = [`call ${file}:${position.line}:${position.column}`];
          const localName = calleeName(callee);
          if (target && localName && localName !== target.name)
            evidence.push(`local name ${localName}`);
          addEdge(
            found.id,
            enclosing(call, file),
            target?.kind === 'REACT_HOOK' ? 'USES_HOOK' : 'CALLS',
            call,
            evidence,
          );
          recordStoreSelector(call, found.id, file);
        } else if (found.kind === 'ambiguous') {
          diagnose(
            call,
            'ambiguous-symbol',
            `Call of '${calleeName(callee) ?? 'symbol'}' resolves to more than one scanned declaration.`,
          );
        } else if (
          (Node.isIdentifier(callee) && found.kind !== 'external') ||
          (Node.isPropertyAccessExpression(callee) && found.kind === 'unindexed')
        ) {
          diagnose(
            call,
            'unresolved-callee',
            `Call of '${calleeName(callee) ?? callee.getText()}' does not resolve to one scanned function.`,
            callee,
          );
        }
        continue;
      }
      diagnose(call, 'dynamic-call', 'Call target is not a static identifier or property.');
    }
  }

  function recordStoreSelector(call: CallExpression, hookId: string, file: string): void {
    const actions = storeActions.get(hookId);
    if (!actions) return;
    const argument = call.getArguments()[0];
    if (!argument || !Node.isExpression(argument)) return;
    const property = directSelectorProperty(argument);
    if (!property) return;
    const methodId = actions.get(property);
    if (!methodId) return;
    const target = enclosing(argument, file);
    if (methodId === target) return;
    addEdge(methodId, target, 'REFERENCES', argument, [
      `selector ${property}`,
      `store action ${property}`,
    ]);
  }

  function collectJsx(sourceFile: SourceFile, file: string): void {
    const tags = [
      ...sourceFile.getDescendantsOfKind(SyntaxKind.JsxOpeningElement),
      ...sourceFile.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement),
    ];
    for (const tag of tags) {
      const nameNode = tag.getTagNameNode();
      if (Node.isIdentifier(nameNode)) {
        if (isIntrinsic(nameNode.getText())) continue;
        const found = lookupIdentifier(nameNode);
        if (found.kind === 'found') {
          addEdge(found.id, enclosing(tag, file), 'RENDERS', tag, [`jsx ${nameNode.getText()}`]);
        } else if (found.kind === 'ambiguous') {
          diagnose(
            tag,
            'ambiguous-symbol',
            `JSX tag '${nameNode.getText()}' resolves to more than one scanned declaration.`,
          );
        } else if (found.kind !== 'external') {
          diagnose(
            tag,
            'unresolved-jsx',
            `JSX tag '${nameNode.getText()}' does not resolve to one scanned component.`,
            nameNode,
          );
        }
        continue;
      }
      if (!Node.isPropertyAccessExpression(nameNode)) continue;
      const found = lookupExpression(nameNode);
      if (found.kind === 'found') {
        addEdge(found.id, enclosing(tag, file), 'RENDERS', tag, [`jsx ${nameNode.getText()}`]);
      } else if (found.kind === 'ambiguous') {
        diagnose(
          tag,
          'ambiguous-symbol',
          `JSX tag '${nameNode.getText()}' resolves to more than one scanned declaration.`,
        );
      }
    }
  }

  function collectReferences(sourceFile: SourceFile, file: string): void {
    for (const identifier of sourceFile.getDescendantsOfKind(SyntaxKind.Identifier)) {
      if (
        isDeclarationIdentifier(identifier) ||
        isCalleeIdentifier(identifier) ||
        isJsxTagIdentifier(identifier) ||
        inTypePosition(identifier) ||
        inJsDoc(identifier)
      ) {
        continue;
      }
      const found = lookupIdentifier(identifier);
      if (found.kind !== 'found') continue;
      const target = nodes.get(found.id);
      const position = location(identifier);
      const evidence = [`reference ${file}:${position.line}:${position.column}`];
      if (target && identifier.getText() !== target.name) {
        evidence.push(`local name ${identifier.getText()}`);
      }
      addEdge(found.id, enclosing(identifier, file), 'REFERENCES', identifier, evidence);
    }
  }

  function collectOwnership(): void {
    const declarations = spans.filter((span) => {
      const node = nodes.get(span.id);
      return node !== undefined && node.kind !== 'MODULE';
    });
    const ordered = [...declarations].sort(compareSpans);
    for (const inner of ordered) {
      let owner: Span | undefined;
      for (const candidate of ordered) {
        if (!strictlyContains(candidate, inner)) continue;
        if (!owner || closerSpan(candidate, owner)) owner = candidate;
      }
      if (!owner || owner.id === inner.id) continue;
      const child = nodes.get(inner.id);
      const parent = nodes.get(owner.id);
      if (!child || !parent || child.kind === 'MODULE' || parent.kind === 'MODULE') continue;
      addEdge(child.id, parent.id, 'ENCLOSED_BY', inner.at, [
        `lexical ${child.file}:${child.line}:${child.column}-${child.endLine}:${child.endColumn}`,
        `owner ${parent.kind} ${parent.name} ${parent.file}:${parent.line}:${parent.column}`,
      ]);
    }
  }

  function enclosing(node: MorphNode, file: string): string {
    const start = node.getStart();
    let best: Span | undefined;
    for (const span of spans) {
      if (span.file !== file || start < span.start || start >= span.end) continue;
      if (!best || span.start > best.start || (span.start === best.start && span.end < best.end)) {
        best = span;
      }
    }
    return best?.id ?? `module:${file}`;
  }

  function addEdge(
    source: string,
    target: string,
    type: StructureEdgeType,
    at: MorphNode,
    evidence: readonly string[],
  ): void {
    if (!nodes.has(source) || !nodes.has(target)) return;
    const file = safeRelativePath(options.projectRoot, at.getSourceFile().getFilePath());
    if (!file) return;
    const position = at.getSourceFile().getLineAndColumnAtPos(at.getStart());
    const key = `${source}\0${target}\0${type}`;
    const existing = edges.get(key);
    if (!existing) {
      edges.set(key, {
        source,
        target,
        type,
        file,
        line: position.line,
        column: position.column,
        evidence: new Set(evidence),
      });
      return;
    }
    for (const item of evidence) existing.evidence.add(item);
    if (
      file < existing.file ||
      (file === existing.file &&
        (position.line < existing.line ||
          (position.line === existing.line && position.column < existing.column)))
    ) {
      existing.file = file;
      existing.line = position.line;
      existing.column = position.column;
    }
  }

  function diagnose(
    at: MorphNode,
    reason: StructureDiagnosticReason,
    detail: string,
    subject?: Expression,
  ): void {
    const file = safeRelativePath(options.projectRoot, at.getSourceFile().getFilePath());
    if (!file) return;
    const position = at.getSourceFile().getLineAndColumnAtPos(at.getStart());
    const classified = classifyDiagnostic(reason, subject, (call) => {
      const callee = unwrapExpression(call.getExpression());
      if (!Node.isIdentifier(callee) && !Node.isPropertyAccessExpression(callee)) return false;
      const found = lookupExpression(callee);
      return found.kind === 'found' && zustandHooks.has(found.id);
    });
    diagnostics.push({
      file,
      line: position.line,
      column: position.column,
      reason,
      detail,
      classification: classified.classification,
      classificationEvidence: classified.classificationEvidence,
    });
  }

  function lookupIdentifier(identifier: Identifier): Lookup {
    return lookupSymbol(identifier.getSymbol());
  }

  function lookupExpression(expression: Expression): Lookup {
    const direct = lookupSymbol(expression.getSymbol());
    if (direct.kind === 'found' || direct.kind === 'ambiguous') return direct;
    if (Node.isIdentifier(expression)) return direct;
    if (Node.isPropertyAccessExpression(expression)) {
      const name = expression.getNameNode();
      if (Node.isIdentifier(name)) {
        const named = lookupIdentifier(name);
        if (named.kind === 'found' || named.kind === 'ambiguous') return named;
        if (direct.kind === 'external') return direct;
        return named.kind === 'external' ? named : direct.kind === 'missing' ? named : direct;
      }
    }
    return direct;
  }

  function lookupSymbol(symbol: Symbol | undefined): Lookup {
    if (!symbol) return { kind: 'missing' };
    let current = symbol;
    for (let hop = 0; hop < ALIAS_HOPS; hop += 1) {
      let next: Symbol | undefined;
      try {
        next = current.getAliasedSymbol();
      } catch {
        break;
      }
      if (!next || next === current) break;
      current = next;
    }
    const local = current
      .getDeclarations()
      .filter((declaration) => !declaration.getSourceFile().getFilePath().includes('node_modules'));
    if (local.length === 0) return { kind: 'external' };
    const ids = new Set<string>();
    let ambiguous = false;
    for (const declaration of local) {
      const bound = index.get(structureKey(declaration));
      if (bound === AMBIGUOUS) ambiguous = true;
      else if (bound) ids.add(bound);
    }
    if (ambiguous || ids.size > 1) return { kind: 'ambiguous' };
    const id = [...ids][0];
    if (id) return { kind: 'found', id };
    return { kind: 'unindexed' };
  }

  function bindNode(node: MorphNode, id: string): void {
    bindKey(structureKey(node), id);
    const symbol = node.getSymbol();
    if (!symbol) return;
    for (const declaration of symbol.getDeclarations()) {
      if (declaration.getSourceFile().getFilePath().includes('node_modules')) continue;
      if (!isFunctionBinding(declaration)) continue;
      bindKey(structureKey(declaration), id);
    }
  }

  function bindKey(key: string, id: string): void {
    const existing = index.get(key);
    if (existing === undefined) {
      index.set(key, id);
      return;
    }
    if (existing !== id) index.set(key, AMBIGUOUS);
  }

  function location(node: MorphNode): { line: number; column: number } {
    return node.getSourceFile().getLineAndColumnAtPos(node.getStart());
  }
}

function structureKey(node: MorphNode): string {
  return `${node.getSourceFile().getFilePath()}:${node.getKind()}:${node.getStart()}:${node.getEnd()}`;
}

function classifyFunction(
  name: string,
  fn: FunctionLike,
): 'FUNCTION' | 'REACT_HOOK' | 'REACT_COMPONENT' {
  if (HOOK_NAME.test(name)) return 'REACT_HOOK';
  if (returnsJsx(fn)) return 'REACT_COMPONENT';
  return 'FUNCTION';
}

function prefix(kind: StructureNodeKind): string {
  if (kind === 'MODULE') return 'module';
  if (kind === 'FUNCTION') return 'function';
  if (kind === 'REACT_HOOK') return 'hook';
  return 'component';
}

function returnsJsx(fn: FunctionLike): boolean {
  const body = fn.getBody();
  if (!body) return false;
  if (!Node.isBlock(body)) return containsJsx(body);
  for (const statement of body.getDescendantsOfKind(SyntaxKind.ReturnStatement)) {
    const owner = statement.getFirstAncestor(
      (ancestor) => isFunctionBoundary(ancestor) && ancestor !== statement,
    );
    if (owner !== fn) continue;
    const expression = statement.getExpression();
    if (expression && containsJsx(expression)) return true;
  }
  return false;
}

function containsJsx(node: MorphNode): boolean {
  if (Node.isJsxElement(node) || Node.isJsxSelfClosingElement(node) || Node.isJsxFragment(node)) {
    return true;
  }
  for (const child of node.getChildren()) {
    if (isFunctionBoundary(child)) continue;
    if (containsJsx(child)) return true;
  }
  return false;
}

function isFunctionBoundary(node: MorphNode): boolean {
  return (
    Node.isFunctionDeclaration(node) ||
    Node.isFunctionExpression(node) ||
    Node.isArrowFunction(node) ||
    Node.isMethodDeclaration(node) ||
    Node.isConstructorDeclaration(node) ||
    Node.isGetAccessorDeclaration(node) ||
    Node.isSetAccessorDeclaration(node)
  );
}

function assignedName(fn: MorphNode): string | null {
  const container = assignedContainer(fn);
  if (!container) return null;
  if (Node.isExportAssignment(container)) return 'default';
  if (Node.isVariableDeclaration(container) || Node.isPropertyAssignment(container)) {
    return staticPropertyName(container.getNameNode());
  }
  return null;
}

function staticPropertyName(name: MorphNode): string | null {
  if (Node.isIdentifier(name)) return name.getText();
  if (
    Node.isStringLiteral(name) ||
    Node.isNumericLiteral(name) ||
    Node.isNoSubstitutionTemplateLiteral(name)
  ) {
    return name.getLiteralText();
  }
  if (Node.isComputedPropertyName(name)) return '(computed)';
  return null;
}

function assignedContainer(fn: MorphNode): MorphNode | undefined {
  let current = fn.getParent();
  for (let step = 0; step < 8 && current; step += 1) {
    if (
      Node.isVariableDeclaration(current) ||
      Node.isExportAssignment(current) ||
      Node.isPropertyAssignment(current)
    ) {
      return current;
    }
    if (!isTransparent(current)) return undefined;
    current = current.getParent();
  }
  return undefined;
}

function isFunctionBinding(declaration: MorphNode): boolean {
  return (
    Node.isFunctionDeclaration(declaration) ||
    Node.isFunctionExpression(declaration) ||
    Node.isArrowFunction(declaration) ||
    Node.isMethodDeclaration(declaration) ||
    Node.isVariableDeclaration(declaration) ||
    Node.isPropertyAssignment(declaration) ||
    Node.isExportAssignment(declaration) ||
    Node.isIdentifier(declaration) ||
    Node.isStringLiteral(declaration)
  );
}

function isTransparent(node: MorphNode): boolean {
  return (
    Node.isParenthesizedExpression(node) ||
    Node.isAsExpression(node) ||
    Node.isTypeAssertion(node) ||
    Node.isNonNullExpression(node) ||
    node.getKind() === SyntaxKind.SatisfiesExpression
  );
}

function isZustandCreate(expression: Expression): boolean {
  const callee = unwrapExpression(expression);
  if (Node.isIdentifier(callee)) {
    return importedValue(
      callee.getSymbol(),
      (specifier, imported) => isZustandModule(specifier) && imported === 'create',
    );
  }
  if (!Node.isPropertyAccessExpression(callee)) return false;
  const name = callee.getNameNode();
  if (!Node.isIdentifier(name) || name.getText() !== 'create') return false;
  return valueImportedFrom(callee.getExpression(), isZustandModule);
}

function isReactUseCallback(expression: Expression): boolean {
  const callee = unwrapExpression(expression);
  if (Node.isIdentifier(callee)) {
    return importedValue(
      callee.getSymbol(),
      (specifier, imported) => specifier === 'react' && imported === 'useCallback',
    );
  }
  if (!Node.isPropertyAccessExpression(callee)) return false;
  const name = callee.getNameNode();
  if (!Node.isIdentifier(name) || name.getText() !== 'useCallback') return false;
  return valueImportedFrom(callee.getExpression(), (specifier) => specifier === 'react');
}

function isZustandModule(specifier: string): boolean {
  return specifier === 'zustand' || specifier.startsWith('zustand/');
}

function importedValue(
  symbol: Symbol | undefined,
  accept: (specifier: string, imported: string) => boolean,
): boolean {
  if (!symbol) return false;
  const seen = new Set<Symbol>();
  let current: Symbol | undefined = symbol;
  for (let hop = 0; hop < ALIAS_HOPS && current && !seen.has(current); hop += 1) {
    seen.add(current);
    for (const declaration of current.getDeclarations()) {
      if (Node.isImportSpecifier(declaration)) {
        const importDeclaration = declaration.getImportDeclaration();
        if (declaration.isTypeOnly() || importDeclaration.isTypeOnly()) continue;
        const imported = declaration.getNameNode().getText();
        const specifier = importDeclaration.getModuleSpecifierValue();
        if (accept(specifier, imported)) return true;
      }
      if (Node.isExportSpecifier(declaration)) {
        const exportDeclaration = declaration.getExportDeclaration();
        if (declaration.isTypeOnly() || exportDeclaration.isTypeOnly()) continue;
        const specifier = exportDeclaration.getModuleSpecifierValue();
        if (!specifier) continue;
        if (accept(specifier, declaration.getNameNode().getText())) return true;
      }
    }
    let next: Symbol | undefined;
    try {
      next = current.getAliasedSymbol();
    } catch {
      break;
    }
    if (!next || next === current) break;
    current = next;
  }
  return false;
}

function valueImportedFrom(
  expression: Expression,
  accept: (specifier: string) => boolean,
): boolean {
  const node = unwrapExpression(expression);
  if (!Node.isIdentifier(node)) return false;
  const symbol = node.getSymbol();
  if (!symbol) return false;
  for (const declaration of symbol.getDeclarations()) {
    const importDeclaration = declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration);
    if (!importDeclaration || importDeclaration.isTypeOnly()) continue;
    const specifier = importDeclaration.getModuleSpecifierValue();
    if (Node.isNamespaceImport(declaration)) {
      if (accept(specifier)) return true;
      continue;
    }
    if (!Node.isImportClause(declaration) || declaration.isTypeOnly()) continue;
    if (!declaration.getDefaultImport()) continue;
    if (accept(specifier)) return true;
  }
  return false;
}

function returnedObject(
  fn: ArrowFunction | FunctionExpression,
): ObjectLiteralExpression | undefined {
  const body = fn.getBody();
  if (!body) return undefined;
  if (!Node.isBlock(body)) {
    if (!Node.isExpression(body)) return undefined;
    const expression = unwrapExpression(body);
    return Node.isObjectLiteralExpression(expression) ? expression : undefined;
  }
  const returns = body.getStatements().filter(Node.isReturnStatement);
  if (returns.length !== 1) return undefined;
  const expression = returns[0]?.getExpression();
  if (!expression) return undefined;
  const unwrapped = unwrapExpression(expression);
  return Node.isObjectLiteralExpression(unwrapped) ? unwrapped : undefined;
}

function directSelectorProperty(argument: Expression): string | null {
  const fn = unwrapExpression(argument);
  if (!Node.isArrowFunction(fn) && !Node.isFunctionExpression(fn)) return null;
  const parameters = fn.getParameters();
  if (parameters.length !== 1) return null;
  const parameter = parameters[0]?.getNameNode();
  if (!parameter || !Node.isIdentifier(parameter)) return null;
  const parameterName = parameter.getText();
  const body = fn.getBody();
  if (!body) return null;
  let expression: Expression | undefined;
  if (Node.isBlock(body)) {
    const statements = body.getStatements();
    const only = statements[0];
    if (statements.length !== 1 || !only || !Node.isReturnStatement(only)) return null;
    expression = only.getExpression();
  } else if (Node.isExpression(body)) {
    expression = body;
  }
  if (!expression) return null;
  const unwrapped = unwrapExpression(expression);
  if (!Node.isPropertyAccessExpression(unwrapped) || unwrapped.hasQuestionDotToken()) return null;
  const object = unwrapped.getExpression();
  if (!Node.isIdentifier(object) || object.getText() !== parameterName) return null;
  const name = unwrapped.getNameNode();
  return Node.isIdentifier(name) ? name.getText() : null;
}

function calleeName(expression: Expression): string | undefined {
  if (Node.isIdentifier(expression)) return expression.getText();
  if (Node.isPropertyAccessExpression(expression)) {
    const name = expression.getNameNode();
    return Node.isIdentifier(name) ? name.getText() : undefined;
  }
  return undefined;
}

function isIntrinsic(name: string): boolean {
  const first = name[0];
  return first !== undefined && first === first.toLowerCase() && first !== first.toUpperCase();
}

function isDeclarationIdentifier(identifier: Identifier): boolean {
  const parent = identifier.getParent();
  if (!parent) return false;
  if (
    Node.isImportSpecifier(parent) ||
    Node.isExportSpecifier(parent) ||
    Node.isNamespaceImport(parent)
  ) {
    return true;
  }
  if (Node.isImportClause(parent)) return parent.getDefaultImport() === identifier;
  if (Node.isJsxAttribute(parent)) return parent.getNameNode() === identifier;
  if (Node.isPropertyAssignment(parent) || Node.isPropertyDeclaration(parent)) {
    return parent.getNameNode() === identifier;
  }
  if (
    Node.isFunctionDeclaration(parent) ||
    Node.isFunctionExpression(parent) ||
    Node.isClassDeclaration(parent) ||
    Node.isClassExpression(parent) ||
    Node.isMethodDeclaration(parent) ||
    Node.isGetAccessorDeclaration(parent) ||
    Node.isSetAccessorDeclaration(parent) ||
    Node.isVariableDeclaration(parent) ||
    Node.isParameterDeclaration(parent) ||
    Node.isBindingElement(parent) ||
    Node.isEnumDeclaration(parent) ||
    Node.isTypeAliasDeclaration(parent) ||
    Node.isInterfaceDeclaration(parent) ||
    Node.isTypeParameterDeclaration(parent)
  ) {
    return parent.getNameNode() === identifier;
  }
  return false;
}

function isCalleeIdentifier(identifier: Identifier): boolean {
  let current: MorphNode = identifier;
  for (let step = 0; step < 8; step += 1) {
    const parent = current.getParent();
    if (!parent) return false;
    if (Node.isCallExpression(parent)) {
      const callee = unwrapExpression(parent.getExpression());
      return (
        callee === identifier ||
        (Node.isPropertyAccessExpression(callee) && callee.getNameNode() === identifier)
      );
    }
    if (isTransparent(parent)) {
      current = parent;
      continue;
    }
    if (Node.isPropertyAccessExpression(parent) && parent.getNameNode() === identifier) {
      current = parent;
      continue;
    }
    return false;
  }
  return false;
}

function isJsxTagIdentifier(identifier: Identifier): boolean {
  const parent = identifier.getParent();
  if (!parent) return false;
  if (isTag(parent) && parent.getTagNameNode() === identifier) return true;
  if (Node.isPropertyAccessExpression(parent) && parent.getNameNode() === identifier) {
    const grand = parent.getParent();
    return !!grand && isTag(grand) && grand.getTagNameNode() === parent;
  }
  return false;
}

function isTag(node: MorphNode): node is MorphNode & { getTagNameNode(): MorphNode } {
  return (
    Node.isJsxOpeningElement(node) ||
    Node.isJsxSelfClosingElement(node) ||
    Node.isJsxClosingElement(node)
  );
}

function inTypePosition(node: MorphNode): boolean {
  return node.getAncestors().some((ancestor) => Node.isTypeNode(ancestor));
}

function inJsDoc(node: MorphNode): boolean {
  return node.getAncestors().some((ancestor) => ancestor.getKindName().startsWith('JSDoc'));
}

function strictlyContains(outer: Span, inner: Span): boolean {
  return (
    outer.file === inner.file &&
    outer.id !== inner.id &&
    outer.start <= inner.start &&
    outer.end >= inner.end &&
    (outer.start < inner.start || outer.end > inner.end)
  );
}

function closerSpan(candidate: Span, current: Span): boolean {
  const candidateWidth = candidate.end - candidate.start;
  const currentWidth = current.end - current.start;
  if (candidateWidth !== currentWidth) return candidateWidth < currentWidth;
  return candidate.id < current.id;
}

function compareSpans(left: Span, right: Span): number {
  return (
    left.file.localeCompare(right.file) ||
    left.start - right.start ||
    left.end - right.end ||
    left.id.localeCompare(right.id)
  );
}

function compareEdges(left: StructureEdge, right: StructureEdge): number {
  return (
    left.source.localeCompare(right.source) ||
    left.target.localeCompare(right.target) ||
    left.type.localeCompare(right.type) ||
    left.file.localeCompare(right.file) ||
    left.line - right.line ||
    left.column - right.column
  );
}

const QUERY_RESULT_METHODS: Readonly<Record<string, readonly string[]>> = {
  useQuery: ['refetch'],
  useSuspenseQuery: ['refetch'],
  useInfiniteQuery: ['refetch', 'fetchNextPage', 'fetchPreviousPage'],
  useSuspenseInfiniteQuery: ['refetch', 'fetchNextPage', 'fetchPreviousPage'],
  useMutation: ['mutate', 'reset'],
};

interface ClassifiedDiagnostic {
  classification: DiagnosticClassification;
  classificationEvidence: string[];
}

type FrameworkHook =
  | { kind: 'react-state'; name: 'useReducer' | 'useState' }
  | { kind: 'router-navigate' }
  | { kind: 'router-tuple' }
  | { kind: 'tanstack'; name: string; methods: ReadonlySet<string> }
  | { kind: 'zustand-store' };

export function countDiagnosticClassifications(
  diagnostics: readonly StructureDiagnostic[],
): DiagnosticClassificationCounts {
  const counts = emptyDiagnosticCounts();
  for (const diagnostic of diagnostics) counts[diagnostic.classification] += 1;
  return counts;
}

export function emptyDiagnosticCounts(): DiagnosticClassificationCounts {
  return {
    'framework-boundary': 0,
    'external-boundary': 0,
    'unsupported-pattern': 0,
    'unresolved-local': 0,
    unknown: 0,
  };
}

function classifyDiagnostic(
  reason: StructureDiagnosticReason,
  subject: Expression | undefined,
  isZustandHookCall: (call: CallExpression) => boolean,
): ClassifiedDiagnostic {
  if (reason === 'dynamic-call') {
    return classified('unsupported-pattern', [
      'call target is not a static identifier or property',
    ]);
  }
  if (reason === 'ambiguous-symbol') {
    return classified('unknown', ['symbol resolves to more than one declaration']);
  }
  if (reason === 'unresolved-import') {
    return classified('unresolved-local', ['relative import does not resolve to a scanned file']);
  }
  if (reason === 'unresolved-symbol') {
    return classified('unknown', ['import symbol is missing']);
  }
  if (!subject) return classified('unknown', ['diagnostic has no symbol']);
  return classifySubject(subject, isZustandHookCall);
}

function classifySubject(
  subject: Expression,
  isZustandHookCall: (call: CallExpression) => boolean,
): ClassifiedDiagnostic {
  const expression = unwrapExpression(subject);
  if (Node.isIdentifier(expression)) return classifyIdentifier(expression, isZustandHookCall);
  if (Node.isPropertyAccessExpression(expression)) {
    return classifyProperty(expression, isZustandHookCall);
  }
  return classified('unknown', ['call target is not an identifier or property']);
}

function classifyIdentifier(
  identifier: Identifier,
  isZustandHookCall: (call: CallExpression) => boolean,
): ClassifiedDiagnostic {
  const declaration = singleLocalDeclaration(identifier.getSymbol());
  if (declaration === 'missing') return classified('unknown', ['symbol is missing']);
  if (declaration === 'ambiguous') {
    return classified('unknown', ['symbol has more than one local declaration']);
  }
  if (Node.isParameterDeclaration(declaration)) {
    if (isZustandFactoryParameter(declaration)) {
      return classified('framework-boundary', [
        `zustand create parameter ${parameterLabel(declaration)}`,
      ]);
    }
    return classified('unresolved-local', [`parameter ${parameterLabel(declaration)}`]);
  }
  if (Node.isBindingElement(declaration)) {
    return classifyBinding(declaration, isZustandHookCall);
  }
  if (Node.isVariableDeclaration(declaration)) {
    return classifyVariable(declaration, isZustandHookCall);
  }
  return classified('unknown', ['symbol declaration is not a verified binding']);
}

function classifyProperty(
  access: PropertyAccessExpression,
  isZustandHookCall: (call: CallExpression) => boolean,
): ClassifiedDiagnostic {
  const nameNode = access.getNameNode();
  if (!Node.isIdentifier(nameNode)) {
    return classified('unknown', ['property name is not static']);
  }
  const property = nameNode.getText();
  const object = unwrapExpression(access.getExpression());
  if (Node.isCallExpression(object)) {
    const callee = unwrapExpression(object.getExpression());
    if (Node.isIdentifier(callee)) {
      const declaration = singleLocalDeclaration(callee.getSymbol());
      if (
        declaration !== 'missing' &&
        declaration !== 'ambiguous' &&
        Node.isParameterDeclaration(declaration) &&
        isZustandFactoryParameter(declaration)
      ) {
        return classified('unsupported-pattern', [
          `call through zustand create parameter ${callee.getText()}`,
        ]);
      }
    }
    return classified('unknown', ['property call target is not a verified binding']);
  }
  if (!Node.isIdentifier(object)) {
    return classified('unknown', ['property call target is not a verified binding']);
  }
  const declaration = singleLocalDeclaration(object.getSymbol());
  if (declaration === 'missing') return classified('unknown', ['symbol is missing']);
  if (declaration === 'ambiguous') {
    return classified('unknown', ['symbol has more than one local declaration']);
  }
  if (Node.isVariableDeclaration(declaration)) {
    const call = asCall(declaration.getInitializer());
    if (!call) return classified('unresolved-local', [`local binding ${object.getText()}`]);
    const hook = frameworkHook(call, isZustandHookCall);
    if (hook?.kind === 'tanstack') {
      if (hook.methods.has(property)) {
        return classified('framework-boundary', [`@tanstack/react-query ${hook.name} ${property}`]);
      }
      return classified('unknown', [
        `property ${property} on @tanstack/react-query ${hook.name} is not a verified method`,
      ]);
    }
    const origin = classifyInitializerCall(call);
    return classified(origin.classification, [
      `property ${property} on ${origin.classificationEvidence[0] ?? 'unverified binding'}`,
    ]);
  }
  if (Node.isParameterDeclaration(declaration) || Node.isBindingElement(declaration)) {
    return classified('unresolved-local', [
      `property ${property} on local binding ${object.getText()}`,
    ]);
  }
  return classified('unknown', ['property call target is not a verified binding']);
}

function classifyBinding(
  element: BindingElement,
  isZustandHookCall: (call: CallExpression) => boolean,
): ClassifiedDiagnostic {
  const pattern = element.getParent();
  const owner = pattern?.getParent();
  const label = Node.isIdentifier(element.getNameNode())
    ? element.getNameNode().getText()
    : 'binding';
  if (owner && Node.isParameterDeclaration(owner)) {
    return classified('unresolved-local', [`parameter ${label}`]);
  }
  if (!owner || !Node.isVariableDeclaration(owner)) {
    return classified('unresolved-local', [`binding ${label}`]);
  }
  const call = asCall(owner.getInitializer());
  if (!call) return classified('unresolved-local', [`binding ${label}`]);
  const hook = frameworkHook(call, isZustandHookCall);
  const index = arrayBindingIndex(element);
  if (hook?.kind === 'react-state' && index === 1) {
    const role = hook.name === 'useState' ? 'setter' : 'dispatch';
    return classified('framework-boundary', [`react ${hook.name} ${role}`]);
  }
  if (hook?.kind === 'react-state') {
    return classified('unknown', [`react ${hook.name} value is not the setter or dispatch`]);
  }
  if (hook?.kind === 'router-tuple' && index === 1) {
    return classified('framework-boundary', ['react-router useSearchParams setter']);
  }
  if (hook?.kind === 'router-tuple') {
    return classified('unknown', ['react-router useSearchParams value is not the setter']);
  }
  const property = objectBindingProperty(element);
  if (hook?.kind === 'tanstack' && property) {
    if (hook.methods.has(property)) {
      return classified('framework-boundary', [`@tanstack/react-query ${hook.name} ${property}`]);
    }
    return classified('unknown', [
      `property ${property} on @tanstack/react-query ${hook.name} is not a verified method`,
    ]);
  }
  return classifyInitializerCall(call);
}

function classifyVariable(
  declaration: VariableDeclaration,
  isZustandHookCall: (call: CallExpression) => boolean,
): ClassifiedDiagnostic {
  const nameNode = declaration.getNameNode();
  const label = Node.isIdentifier(nameNode) ? nameNode.getText() : 'binding';
  const call = asCall(declaration.getInitializer());
  if (!call) return classified('unresolved-local', [`local binding ${label}`]);
  const hook = frameworkHook(call, isZustandHookCall);
  if (hook?.kind === 'router-navigate') {
    return classified('framework-boundary', ['react-router useNavigate']);
  }
  if (hook?.kind === 'zustand-store') {
    const argument = call.getArguments()[0];
    const property =
      argument && Node.isExpression(argument) ? directSelectorProperty(argument) : null;
    if (property) {
      return classified('unsupported-pattern', [`selected zustand action ${property}`]);
    }
    return classified('unsupported-pattern', ['zustand hook result binding']);
  }
  if (hook?.kind === 'tanstack') {
    return classified('unknown', [
      `@tanstack/react-query ${hook.name} result is not a verified method`,
    ]);
  }
  if (hook?.kind === 'react-state' || hook?.kind === 'router-tuple') {
    return classified('unknown', ['hook result is not a verified method or setter']);
  }
  return classifyInitializerCall(call);
}

function classifyInitializerCall(call: CallExpression): ClassifiedDiagnostic {
  const callee = unwrapExpression(call.getExpression());
  const label =
    Node.isIdentifier(callee) || Node.isPropertyAccessExpression(callee)
      ? callee.getText()
      : 'binding';
  if (importValueStatus(calleeSymbol(callee)) === 'type-only') {
    return classified('unknown', ['import is type-only']);
  }
  const imported = bareImport(callee);
  if (imported && !isRelativeModule(imported.module)) {
    return classifyImportedInitializer(imported, callee, label);
  }
  const named = namedPropertyImport(callee);
  if (named && !isRelativeModule(named.module)) {
    const resolved = moduleSourcePath(callee);
    if (resolved && !isNodeModulesPath(resolved)) {
      return classified('unresolved-local', [`local call ${label}`]);
    }
    return classified('unknown', [`unverified ${named.module} ${named.name} result`]);
  }
  if (Node.isIdentifier(callee) || Node.isPropertyAccessExpression(callee)) {
    return classified('unresolved-local', [`local call ${label}`]);
  }
  return classified('unknown', ['initializer is not a verified binding']);
}

function classifyImportedInitializer(
  imported: { module: string; name: string },
  callee: Expression,
  label: string,
): ClassifiedDiagnostic {
  const resolved = moduleSourcePath(callee);
  if (resolved && !isNodeModulesPath(resolved)) {
    return classified('unresolved-local', [`local call ${label}`]);
  }
  if (isFrameworkPackage(imported.module)) {
    return classified('unknown', [`unverified ${imported.module} ${imported.name} result`]);
  }
  if (resolved && isNodeModulesPath(resolved)) {
    return classified('external-boundary', [
      `external module ${imported.module} import ${imported.name}`,
    ]);
  }
  return classified('unknown', [`module ${imported.module} does not resolve`]);
}

function frameworkHook(
  call: CallExpression,
  isZustandHookCall: (call: CallExpression) => boolean,
): FrameworkHook | undefined {
  const callee = call.getExpression();
  if (isImportedCall(callee, (module) => module === 'react', 'useState')) {
    return { kind: 'react-state', name: 'useState' };
  }
  if (isImportedCall(callee, (module) => module === 'react', 'useReducer')) {
    return { kind: 'react-state', name: 'useReducer' };
  }
  if (isImportedCall(callee, isRouterModule, 'useNavigate')) return { kind: 'router-navigate' };
  if (isImportedCall(callee, isRouterModule, 'useSearchParams')) return { kind: 'router-tuple' };
  for (const [name, methods] of Object.entries(QUERY_RESULT_METHODS)) {
    if (isImportedCall(callee, (module) => module === '@tanstack/react-query', name)) {
      return { kind: 'tanstack', name, methods: new Set(methods) };
    }
  }
  if (isZustandHookCall(call)) return { kind: 'zustand-store' };
  return undefined;
}

function isImportedCall(
  expression: Expression,
  acceptModule: (module: string) => boolean,
  imported: string,
): boolean {
  const callee = unwrapExpression(expression);
  if (Node.isIdentifier(callee)) {
    return importedValue(
      callee.getSymbol(),
      (module, name) => acceptModule(module) && name === imported,
    );
  }
  if (!Node.isPropertyAccessExpression(callee)) return false;
  const name = callee.getNameNode();
  if (!Node.isIdentifier(name) || name.getText() !== imported) return false;
  return valueImportedFrom(callee.getExpression(), acceptModule);
}

function bareImport(expression: Expression): { module: string; name: string } | undefined {
  const callee = unwrapExpression(expression);
  if (Node.isIdentifier(callee)) return readImportedName(callee.getSymbol());
  if (!Node.isPropertyAccessExpression(callee)) return undefined;
  const name = callee.getNameNode();
  if (!Node.isIdentifier(name)) return undefined;
  const module = namespaceOrDefaultModule(callee.getExpression());
  if (!module) return undefined;
  return { module, name: name.getText() };
}

function readImportedName(
  symbol: Symbol | undefined,
): { module: string; name: string } | undefined {
  if (!symbol) return undefined;
  const seen = new Set<Symbol>();
  let current: Symbol | undefined = symbol;
  for (let hop = 0; hop < ALIAS_HOPS && current && !seen.has(current); hop += 1) {
    seen.add(current);
    for (const declaration of current.getDeclarations()) {
      if (Node.isImportSpecifier(declaration)) {
        const importDeclaration = declaration.getImportDeclaration();
        if (declaration.isTypeOnly() || importDeclaration.isTypeOnly()) continue;
        return {
          module: importDeclaration.getModuleSpecifierValue(),
          name: declaration.getNameNode().getText(),
        };
      }
      if (Node.isExportSpecifier(declaration)) {
        const exportDeclaration = declaration.getExportDeclaration();
        if (declaration.isTypeOnly() || exportDeclaration.isTypeOnly()) continue;
        const module = exportDeclaration.getModuleSpecifierValue();
        if (!module) continue;
        return { module, name: declaration.getNameNode().getText() };
      }
    }
    let next: Symbol | undefined;
    try {
      next = current.getAliasedSymbol();
    } catch {
      break;
    }
    if (!next || next === current) break;
    current = next;
  }
  return undefined;
}

function namespaceOrDefaultModule(expression: Expression): string | undefined {
  const node = unwrapExpression(expression);
  if (!Node.isIdentifier(node)) return undefined;
  const symbol = node.getSymbol();
  if (!symbol) return undefined;
  for (const declaration of symbol.getDeclarations()) {
    const importDeclaration = declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration);
    if (!importDeclaration || importDeclaration.isTypeOnly()) continue;
    if (Node.isNamespaceImport(declaration)) return importDeclaration.getModuleSpecifierValue();
    if (!Node.isImportClause(declaration) || declaration.isTypeOnly()) continue;
    if (!declaration.getDefaultImport()) continue;
    return importDeclaration.getModuleSpecifierValue();
  }
  return undefined;
}

function isRouterModule(module: string): boolean {
  return module === 'react-router' || module === 'react-router-dom';
}

function isFrameworkPackage(module: string): boolean {
  return (
    module === 'react' ||
    isRouterModule(module) ||
    module === '@tanstack/react-query' ||
    isZustandModule(module)
  );
}

function isRelativeModule(module: string): boolean {
  return module.startsWith('./') || module.startsWith('../');
}

function isNodeModulesPath(filePath: string): boolean {
  return filePath.split(/[/\\]/).includes('node_modules');
}

function calleeSymbol(expression: Expression): Symbol | undefined {
  const node = unwrapExpression(expression);
  if (Node.isIdentifier(node)) return node.getSymbol();
  if (!Node.isPropertyAccessExpression(node)) return undefined;
  const object = unwrapExpression(node.getExpression());
  return Node.isIdentifier(object) ? object.getSymbol() : undefined;
}

function namedPropertyImport(expression: Expression): { module: string; name: string } | undefined {
  const callee = unwrapExpression(expression);
  if (!Node.isPropertyAccessExpression(callee)) return undefined;
  const object = unwrapExpression(callee.getExpression());
  if (!Node.isIdentifier(object) || namespaceOrDefaultModule(object)) return undefined;
  return readImportedName(object.getSymbol());
}

function importValueStatus(symbol: Symbol | undefined): 'none' | 'type-only' | 'value' {
  if (!symbol) return 'none';
  const seen = new Set<Symbol>();
  let current: Symbol | undefined = symbol;
  let sawType = false;
  for (let hop = 0; hop < ALIAS_HOPS && current && !seen.has(current); hop += 1) {
    seen.add(current);
    for (const declaration of current.getDeclarations()) {
      const status = declarationImportStatus(declaration);
      if (status === 'value') return 'value';
      if (status === 'type-only') sawType = true;
    }
    let next: Symbol | undefined;
    try {
      next = current.getAliasedSymbol();
    } catch {
      break;
    }
    if (!next || next === current) break;
    current = next;
  }
  return sawType ? 'type-only' : 'none';
}

function declarationImportStatus(declaration: MorphNode): 'none' | 'type-only' | 'value' {
  if (Node.isImportSpecifier(declaration)) {
    const parent = declaration.getImportDeclaration();
    return declaration.isTypeOnly() || parent.isTypeOnly() ? 'type-only' : 'value';
  }
  if (Node.isExportSpecifier(declaration)) {
    const parent = declaration.getExportDeclaration();
    return declaration.isTypeOnly() || parent.isTypeOnly() ? 'type-only' : 'value';
  }
  if (Node.isNamespaceImport(declaration)) {
    const parent = declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration);
    if (!parent) return 'none';
    return parent.isTypeOnly() ? 'type-only' : 'value';
  }
  if (Node.isImportClause(declaration)) {
    const parent = declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration);
    if (!parent || !declaration.getDefaultImport()) return 'none';
    return parent.isTypeOnly() || declaration.isTypeOnly() ? 'type-only' : 'value';
  }
  return 'none';
}

function moduleSourcePath(expression: Expression): string | undefined {
  const node = unwrapExpression(expression);
  const owner = Node.isPropertyAccessExpression(node)
    ? unwrapExpression(node.getExpression())
    : node;
  const symbol = Node.isIdentifier(owner) ? owner.getSymbol() : undefined;
  if (!symbol) return undefined;
  const seen = new Set<Symbol>();
  let current: Symbol | undefined = symbol;
  for (let hop = 0; hop < ALIAS_HOPS && current && !seen.has(current); hop += 1) {
    seen.add(current);
    for (const declaration of current.getDeclarations()) {
      const importDeclaration = declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration);
      const resolved = importDeclaration?.getModuleSpecifierSourceFile();
      if (resolved) return resolved.getFilePath();
    }
    let next: Symbol | undefined;
    try {
      next = current.getAliasedSymbol();
    } catch {
      break;
    }
    if (!next || next === current) break;
    current = next;
  }
  return undefined;
}

function isZustandFactoryParameter(parameter: ParameterDeclaration): boolean {
  let current: MorphNode = parameter.getParent() ?? parameter;
  if (!Node.isArrowFunction(current) && !Node.isFunctionExpression(current)) return false;
  for (let step = 0; step < 6; step += 1) {
    const parent = current.getParent();
    if (!parent) return false;
    if (Node.isCallExpression(parent)) {
      const first = parent.getArguments()[0];
      if (!first || !Node.isExpression(first) || unwrapExpression(first) !== current) return false;
      return isZustandCreate(unwrapExpression(parent.getExpression()));
    }
    if (!isTransparent(parent)) return false;
    current = parent;
  }
  return false;
}

function singleLocalDeclaration(symbol: Symbol | undefined): 'ambiguous' | 'missing' | MorphNode {
  if (!symbol) return 'missing';
  const declarations = symbol
    .getDeclarations()
    .filter((declaration) => !declaration.getSourceFile().getFilePath().includes('node_modules'));
  if (declarations.length === 0) return 'missing';
  if (declarations.length > 1) return 'ambiguous';
  return declarations[0] ?? 'missing';
}

function arrayBindingIndex(element: BindingElement): number | undefined {
  const pattern = element.getParent();
  if (!pattern || !Node.isArrayBindingPattern(pattern) || element.getDotDotDotToken())
    return undefined;
  const index = pattern.getElements().findIndex((item) => item === element);
  return index >= 0 ? index : undefined;
}

function objectBindingProperty(element: BindingElement): string | undefined {
  const pattern = element.getParent();
  if (!pattern || !Node.isObjectBindingPattern(pattern)) return undefined;
  const property = element.getPropertyNameNode();
  if (property && Node.isIdentifier(property)) return property.getText();
  const name = element.getNameNode();
  return Node.isIdentifier(name) ? name.getText() : undefined;
}

function parameterLabel(parameter: ParameterDeclaration): string {
  const name = parameter.getNameNode();
  return Node.isIdentifier(name) ? name.getText() : 'parameter';
}

function asCall(expression: Expression | undefined): CallExpression | undefined {
  if (!expression) return undefined;
  const unwrapped = unwrapExpression(expression);
  return Node.isCallExpression(unwrapped) ? unwrapped : undefined;
}

function classified(
  classification: DiagnosticClassification,
  evidence: readonly string[],
): ClassifiedDiagnostic {
  return {
    classification,
    classificationEvidence: [...new Set(evidence)].sort((left, right) => left.localeCompare(right)),
  };
}

function dedupeDiagnostics(diagnostics: readonly StructureDiagnostic[]): StructureDiagnostic[] {
  const sorted = [...diagnostics].sort(
    (left, right) =>
      left.file.localeCompare(right.file) ||
      left.line - right.line ||
      left.column - right.column ||
      left.reason.localeCompare(right.reason) ||
      left.detail.localeCompare(right.detail) ||
      left.classification.localeCompare(right.classification) ||
      left.classificationEvidence.join('\0').localeCompare(right.classificationEvidence.join('\0')),
  );
  const unique: StructureDiagnostic[] = [];
  const seen = new Set<string>();
  for (const diagnostic of sorted) {
    const key = JSON.stringify([
      diagnostic.file,
      diagnostic.line,
      diagnostic.column,
      diagnostic.reason,
      diagnostic.detail,
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(diagnostic);
  }
  return unique;
}
