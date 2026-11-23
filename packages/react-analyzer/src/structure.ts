import {
  Node,
  SyntaxKind,
  type ArrowFunction,
  type ExportDeclaration,
  type Expression,
  type FunctionDeclaration,
  type FunctionExpression,
  type Identifier,
  type MethodDeclaration,
  type ImportDeclaration,
  type Node as MorphNode,
  type SourceFile,
  type Symbol,
} from 'ts-morph';
import { unwrapExpression } from './bindings.js';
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
 * module. Nothing in this pass executes source or reads the network.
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
}

export interface StructureAnalysis {
  nodes: StructureNode[];
  edges: StructureEdge[];
  diagnostics: StructureDiagnostic[];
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

export function analyzeStructure(options: AnalyzeOptions): StructureAnalysis {
  const { project, files } = openFrontendProject(options);
  const nodes = new Map<string, StructureNode>();
  const spans: Span[] = [];
  const index = new Map<string, string>();
  const edges = new Map<string, DraftEdge>();
  const diagnostics: StructureDiagnostic[] = [];

  const scanned = project
    .getSourceFiles()
    .filter((sourceFile) => isScannedFile(sourceFile, files))
    .flatMap((sourceFile) => {
      const file = safeRelativePath(options.projectRoot, sourceFile.getFilePath());
      return file ? [{ sourceFile, file }] : [];
    })
    .sort((left, right) => left.file.localeCompare(right.file));

  for (const entry of scanned) addModule(entry.sourceFile, entry.file);
  for (const entry of scanned) collectFunctions(entry.sourceFile, entry.file);
  for (const entry of scanned) collectImports(entry.sourceFile, entry.file);
  for (const entry of scanned) collectReexports(entry.sourceFile, entry.file);
  for (const entry of scanned) collectCalls(entry.sourceFile, entry.file);
  for (const entry of scanned) collectJsx(entry.sourceFile, entry.file);
  for (const entry of scanned) collectReferences(entry.sourceFile, entry.file);
  collectOwnership();

  return {
    nodes: [...nodes.values()].sort((left, right) => left.id.localeCompare(right.id)),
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
    diagnostics: dedupeDiagnostics(diagnostics),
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

  function addFunction(fn: FunctionLike, name: string, file: string): void {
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
          );
        }
        continue;
      }
      diagnose(call, 'dynamic-call', 'Call target is not a static identifier or property.');
    }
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

  function diagnose(at: MorphNode, reason: StructureDiagnosticReason, detail: string): void {
    const file = safeRelativePath(options.projectRoot, at.getSourceFile().getFilePath());
    if (!file) return;
    const position = at.getSourceFile().getLineAndColumnAtPos(at.getStart());
    diagnostics.push({
      file,
      line: position.line,
      column: position.column,
      reason,
      detail,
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

function dedupeDiagnostics(diagnostics: readonly StructureDiagnostic[]): StructureDiagnostic[] {
  const sorted = [...diagnostics].sort(
    (left, right) =>
      left.file.localeCompare(right.file) ||
      left.line - right.line ||
      left.column - right.column ||
      left.reason.localeCompare(right.reason) ||
      left.detail.localeCompare(right.detail),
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
