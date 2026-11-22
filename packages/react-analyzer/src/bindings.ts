import {
  Node,
  SyntaxKind,
  VariableDeclarationKind,
  type Expression,
  type Identifier,
  type Node as MorphNode,
  type Symbol,
  type VariableDeclaration,
} from 'ts-morph';

export function unwrapExpression(expression: Expression): Expression {
  let current = expression;
  for (let index = 0; index < 10; index += 1) {
    if (
      Node.isParenthesizedExpression(current) ||
      Node.isAsExpression(current) ||
      Node.isTypeAssertion(current) ||
      Node.isNonNullExpression(current) ||
      current.getKind() === SyntaxKind.SatisfiesExpression
    ) {
      current = (current as Expression & { getExpression(): Expression }).getExpression();
      continue;
    }
    break;
  }
  return current;
}

export function isConstVariable(declaration: VariableDeclaration): boolean {
  const list = declaration.getParent();
  return (
    Node.isVariableDeclarationList(list) &&
    list.getDeclarationKind() === VariableDeclarationKind.Const
  );
}

export function nodeKey(node: MorphNode): string {
  return `${node.getSourceFile().getFilePath()}:${node.getStart()}`;
}

export function resolveValueDeclaration(identifier: Identifier): MorphNode | undefined {
  const symbol = identifier.getSymbol();
  if (!symbol) return undefined;
  const target = aliased(symbol);
  const declarations = target.getDeclarations();
  return declarations.find(
    (declaration) => !declaration.getSourceFile().getFilePath().includes('node_modules'),
  );
}

export function moduleSpecifier(identifier: Identifier): string | undefined {
  const symbol = identifier.getSymbol();
  if (!symbol) return undefined;
  for (const declaration of symbol.getDeclarations()) {
    const specifier = specifierFromDeclaration(declaration);
    if (specifier) return specifier;
  }
  try {
    const aliasedSymbol = symbol.getAliasedSymbol();
    if (!aliasedSymbol) return undefined;
    for (const declaration of aliasedSymbol.getDeclarations()) {
      const filePath = declaration.getSourceFile().getFilePath();
      if (filePath.includes(`${separator()}axios${separator()}`)) return 'axios';
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function resolveConstString(
  expression: Expression,
  seen = new Set<string>(),
  depth = 0,
): string | undefined {
  if (depth > 8) return undefined;
  const current = unwrapExpression(expression);
  if (Node.isStringLiteral(current) || Node.isNoSubstitutionTemplateLiteral(current)) {
    return current.getLiteralText();
  }
  if (Node.isTemplateExpression(current)) {
    let value = current.getHead().getLiteralText();
    for (const span of current.getTemplateSpans()) {
      const inner = resolveConstString(span.getExpression(), seen, depth + 1);
      if (inner === undefined) return undefined;
      value += inner + span.getLiteral().getLiteralText();
    }
    return value;
  }
  if (
    Node.isBinaryExpression(current) &&
    current.getOperatorToken().getKind() === SyntaxKind.PlusToken
  ) {
    const left = resolveConstString(current.getLeft(), seen, depth + 1);
    const right = resolveConstString(current.getRight(), seen, depth + 1);
    if (left === undefined || right === undefined) return undefined;
    return left + right;
  }
  if (!Node.isIdentifier(current)) return undefined;
  const declaration = resolveValueDeclaration(current);
  if (!declaration || !Node.isVariableDeclaration(declaration) || !isConstVariable(declaration))
    return undefined;
  const key = nodeKey(declaration);
  if (seen.has(key)) return undefined;
  seen.add(key);
  const initializer = declaration.getInitializer();
  if (!initializer) return undefined;
  return resolveConstString(initializer, seen, depth + 1);
}

function aliased(symbol: Symbol): Symbol {
  try {
    return symbol.getAliasedSymbol() ?? symbol;
  } catch {
    return symbol;
  }
}

function specifierFromDeclaration(declaration: MorphNode): string | undefined {
  if (
    !Node.isImportSpecifier(declaration) &&
    !Node.isImportClause(declaration) &&
    !Node.isNamespaceImport(declaration)
  ) {
    return undefined;
  }
  return declaration
    .getFirstAncestorByKind(SyntaxKind.ImportDeclaration)
    ?.getModuleSpecifierValue();
}

function separator(): string {
  return process.platform === 'win32' ? '\\' : '/';
}
