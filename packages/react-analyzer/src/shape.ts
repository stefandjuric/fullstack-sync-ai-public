import path from 'node:path';
import {
  Node,
  SyntaxKind,
  type Expression,
  type InterfaceDeclaration,
  type Type,
  type TypeLiteralNode,
  type TypeNode,
} from 'ts-morph';
import type { InferredTypeShape } from './types.js';

export function readExpressionShape(expression: Expression): {
  shape: InferredTypeShape;
  closed: boolean;
} {
  try {
    const type = expression.getType();
    const shape = shapeFromType(type, 0, []);
    const closed =
      shape.kind === 'object' && !type.getStringIndexType() && !type.getNumberIndexType();
    return { shape, closed };
  } catch {
    return { shape: { kind: 'unknown' }, closed: false };
  }
}

export function readShape(typeNode: TypeNode): InferredTypeShape {
  try {
    const fromChecker = shapeFromType(typeNode.getType(), 0, []);
    if (fromChecker.kind !== 'unknown') return fromChecker;
  } catch {
    // The AST fallback below does not evaluate code.
  }
  try {
    return shapeFromAst(typeNode, 0, new Set());
  } catch {
    return { kind: 'unknown' };
  }
}

function shapeFromType(type: Type, depth: number, stack: number[]): InferredTypeShape {
  if (depth > 8) return { kind: 'unknown' };
  const id = (type.compilerType as { id?: number }).id;
  if (typeof id === 'number' && stack.includes(id)) return { kind: 'unknown' };
  const next = typeof id === 'number' ? [...stack, id] : stack;
  if (isErrorType(type) || type.isAny() || type.isUnknown() || type.isNever())
    return { kind: 'unknown' };

  const symbolName = type.getSymbol()?.getName();
  if (
    (symbolName === 'Promise' || type.getAliasSymbol()?.getName() === 'Promise') &&
    type.getTypeArguments()[0]
  ) {
    return shapeFromType(type.getTypeArguments()[0]!, depth + 1, next);
  }
  if (type.isArray() || symbolName === 'Array' || symbolName === 'ReadonlyArray') {
    if (type.isTuple()) return { kind: 'unknown' };
    const element = type.getArrayElementType();
    if (!element) return { kind: 'unknown' };
    return { kind: 'array', items: shapeFromType(element, depth + 1, next) };
  }
  if (type.isNull()) return { kind: 'null' };
  if (type.isUndefined() || type.isVoid()) return { kind: 'unknown' };
  if (type.isBoolean()) return { kind: 'boolean' };
  if (type.isStringLiteral())
    return { kind: 'literal', literal: String(type.getLiteralValue() ?? '') };
  if (type.isNumberLiteral()) return { kind: 'literal', literal: Number(type.getLiteralValue()) };
  if (type.isBooleanLiteral()) return booleanLiteralShape(type);
  if (type.isUnion()) return unionShape(type, depth, next);
  if (type.isString()) return { kind: 'string' };
  if (type.isNumber()) return { kind: 'number' };
  if (type.getCallSignatures().length > 0 && type.getProperties().length === 0)
    return { kind: 'unknown' };

  const properties = objectProperties(type, depth, next);
  if (properties) return { kind: 'object', properties };
  return { kind: 'unknown' };
}

function unionShape(type: Type, depth: number, stack: number[]): InferredTypeShape {
  const parts = type.getUnionTypes();
  const nonNull = parts.filter((part) => !part.isNull() && !part.isUndefined());
  const nullable = parts.some((part) => part.isNull());
  const only = nonNull[0];
  if (nonNull.length === 1 && only) {
    const inner = shapeFromType(only, depth + 1, stack);
    return { ...inner, nullable: nullable || inner.nullable === true };
  }
  if (nonNull.length > 0 && nonNull.every((part) => part.isBooleanLiteral() || part.isBoolean())) {
    return { kind: 'boolean', nullable };
  }
  if (
    nonNull.length > 0 &&
    nonNull.every(
      (part) => part.isStringLiteral() || part.isNumberLiteral() || part.isBooleanLiteral(),
    )
  ) {
    return {
      kind: 'union',
      nullable,
      literals: nonNull.map((part) => literalOf(part)),
    };
  }
  return { kind: 'unknown', nullable };
}

function booleanLiteralShape(type: Type): InferredTypeShape {
  const value = literalOf(type);
  return typeof value === 'boolean' ? { kind: 'literal', literal: value } : { kind: 'boolean' };
}

function literalOf(type: Type): string | number | boolean {
  const value = type.getLiteralValue();
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    return value;
  const intrinsic = (type.compilerType as { intrinsicName?: string }).intrinsicName;
  if (intrinsic === 'true') return true;
  if (intrinsic === 'false') return false;
  return String(value);
}

function objectProperties(
  type: Type,
  depth: number,
  stack: number[],
): InferredTypeShape['properties'] | null {
  if (!type.isObject()) return null;
  const properties: NonNullable<InferredTypeShape['properties']> = [];
  for (const property of type.getProperties()) {
    const declarations = property.getDeclarations();
    const declaredInProject = declarations.some((declaration) =>
      isProjectSource(declaration.getSourceFile().getFilePath()),
    );
    if (!declaredInProject) continue;
    const declaration = property.getValueDeclaration() ?? declarations[0];
    if (!declaration) continue;
    if (Node.isMethodDeclaration(declaration) || Node.isMethodSignature(declaration)) continue;
    properties.push({
      name: property.getName(),
      optional: property.isOptional(),
      shape: shapeFromType(property.getTypeAtLocation(declaration), depth + 1, stack),
    });
  }
  return properties.length > 0 ? properties : null;
}

function shapeFromAst(typeNode: TypeNode, depth: number, seen: Set<string>): InferredTypeShape {
  if (depth > 8) return { kind: 'unknown' };
  if (Node.isParenthesizedTypeNode(typeNode))
    return shapeFromAst(typeNode.getTypeNode(), depth + 1, seen);
  if (Node.isArrayTypeNode(typeNode)) {
    return { kind: 'array', items: shapeFromAst(typeNode.getElementTypeNode(), depth + 1, seen) };
  }
  if (Node.isUnionTypeNode(typeNode)) {
    const parts = typeNode.getTypeNodes().map((part) => shapeFromAst(part, depth + 1, seen));
    const nonNull = parts.filter((part) => part.kind !== 'null' && part.kind !== 'unknown');
    const nullable = parts.some((part) => part.kind === 'null');
    const only = nonNull[0];
    if (nonNull.length === 1 && only)
      return { ...only, nullable: nullable || only.nullable === true };
    if (nonNull.every((part) => part.kind === 'literal' && part.literal !== undefined)) {
      return { kind: 'union', nullable, literals: nonNull.map((part) => part.literal!) };
    }
    return { kind: 'unknown', nullable };
  }
  if (Node.isLiteralTypeNode(typeNode)) {
    const literal = typeNode.getLiteral();
    if (Node.isStringLiteral(literal))
      return { kind: 'literal', literal: literal.getLiteralText() };
    if (Node.isNumericLiteral(literal))
      return { kind: 'literal', literal: Number(literal.getText()) };
    if (literal.getKind() === SyntaxKind.TrueKeyword) return { kind: 'literal', literal: true };
    if (literal.getKind() === SyntaxKind.FalseKeyword) return { kind: 'literal', literal: false };
    if (literal.getKind() === SyntaxKind.NullKeyword) return { kind: 'null' };
  }
  if (typeNode.getKind() === SyntaxKind.StringKeyword) return { kind: 'string' };
  if (typeNode.getKind() === SyntaxKind.NumberKeyword) return { kind: 'number' };
  if (typeNode.getKind() === SyntaxKind.BooleanKeyword) return { kind: 'boolean' };
  if (typeNode.getKind() === SyntaxKind.NullKeyword) return { kind: 'null' };
  if (Node.isTypeLiteral(typeNode)) return typeLiteralShape(typeNode, depth, seen);
  if (Node.isTypeReference(typeNode)) {
    const name = typeNode.getTypeName().getText();
    const typeArguments = typeNode.getTypeArguments();
    const first = typeArguments[0];
    if ((name === 'Array' || name === 'ReadonlyArray' || name === 'Promise') && first) {
      const inner = shapeFromAst(first, depth + 1, seen);
      return name === 'Promise' ? inner : { kind: 'array', items: inner };
    }
    const key = `${typeNode.getSourceFile().getFilePath()}:${name}`;
    if (seen.has(key)) return { kind: 'unknown' };
    const declaration = resolveAliasDeclaration(typeNode);
    if (declaration && Node.isInterfaceDeclaration(declaration)) {
      seen.add(key);
      return interfaceShape(declaration, depth, seen);
    }
    if (declaration && Node.isTypeAliasDeclaration(declaration)) {
      seen.add(key);
      const aliasNode = declaration.getTypeNode();
      return aliasNode ? shapeFromAst(aliasNode, depth + 1, seen) : { kind: 'unknown' };
    }
  }
  return { kind: 'unknown' };
}

function interfaceShape(
  declaration: InterfaceDeclaration,
  depth: number,
  seen: Set<string>,
): InferredTypeShape {
  return membersShape(declaration.getMembers(), depth, seen);
}

function typeLiteralShape(
  typeNode: TypeLiteralNode,
  depth: number,
  seen: Set<string>,
): InferredTypeShape {
  return membersShape(typeNode.getMembers(), depth, seen);
}

function membersShape(members: Node[], depth: number, seen: Set<string>): InferredTypeShape {
  const properties: NonNullable<InferredTypeShape['properties']> = [];
  for (const member of members) {
    if (!Node.isPropertySignature(member)) continue;
    const typeNode = member.getTypeNode();
    properties.push({
      name: member.getName(),
      optional: member.hasQuestionToken(),
      shape: typeNode ? shapeFromAst(typeNode, depth + 1, seen) : { kind: 'unknown' },
    });
  }
  return properties.length > 0 ? { kind: 'object', properties } : { kind: 'unknown' };
}

function resolveAliasDeclaration(typeNode: TypeNode): Node | undefined {
  if (!Node.isTypeReference(typeNode)) return undefined;
  const name = typeNode.getTypeName();
  const symbol = name.getSymbol();
  if (!symbol) return undefined;
  const symbols = [symbol];
  try {
    const aliasedSymbol = symbol.getAliasedSymbol();
    if (aliasedSymbol) symbols.unshift(aliasedSymbol);
  } catch {
    // The symbol is already the target declaration.
  }
  for (const candidate of symbols) {
    const declaration = candidate
      .getDeclarations()
      .find((item) => isProjectSource(item.getSourceFile().getFilePath()));
    if (
      declaration &&
      (Node.isInterfaceDeclaration(declaration) || Node.isTypeAliasDeclaration(declaration))
    ) {
      return declaration;
    }
  }
  return undefined;
}

function isProjectSource(filePath: string): boolean {
  const normalized = filePath.split(path.sep).join('/');
  return !normalized.includes('/node_modules/') && !normalized.includes('/typescript/lib/');
}

function isErrorType(type: Type): boolean {
  return (type.compilerType as { intrinsicName?: string }).intrinsicName === 'error';
}
