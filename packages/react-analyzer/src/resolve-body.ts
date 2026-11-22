import { Node, SyntaxKind, type Expression, type ObjectLiteralExpression } from 'ts-morph';
import {
  isConstVariable,
  nodeKey,
  resolveConstString,
  resolveValueDeclaration,
  unwrapExpression,
} from './bindings.js';
import { readExpressionShape } from './shape.js';
import type { InferredTypeShape, RequestBodyInfo, RequestProperty } from './types.js';

export function absentBody(): RequestBodyInfo {
  return { presence: 'absent', closed: true, properties: [] };
}

export function unknownBody(): RequestBodyInfo {
  return { presence: 'unknown', closed: false, properties: [] };
}

export function resolveRequestBody(
  expression: Expression | undefined,
  presence: RequestBodyInfo['presence'],
): RequestBodyInfo {
  if (presence === 'absent') return absentBody();
  if (presence === 'unknown' || !expression) return unknownBody();
  return readBody(expression, new Set(), 0);
}

function readBody(expression: Expression, seen: Set<string>, depth: number): RequestBodyInfo {
  if (depth > 6) return unknownBody();
  const current = unwrapExpression(expression);
  if (Node.isCallExpression(current) && isJsonStringify(current)) {
    const argument = current.getArguments()[0];
    if (!argument || !Node.isExpression(argument)) return unknownBody();
    return readBody(argument, seen, depth + 1);
  }
  if (Node.isIdentifier(current)) {
    const declaration = resolveValueDeclaration(current);
    if (declaration && Node.isVariableDeclaration(declaration) && isConstVariable(declaration)) {
      const key = nodeKey(declaration);
      if (seen.has(key)) return unknownBody();
      seen.add(key);
      const initializer = declaration.getInitializer();
      if (initializer) return readBody(initializer, seen, depth + 1);
    }
    return typedBody(current);
  }
  if (Node.isObjectLiteralExpression(current)) return readObject(current, seen, depth);
  if (Node.isCallExpression(current)) return typedBody(current);
  return typedBody(current);
}

function typedBody(expression: Expression): RequestBodyInfo {
  const read = readExpressionShape(expression);
  if (read.shape.kind === 'unknown') {
    return { presence: 'present', closed: false, properties: [], shape: read.shape };
  }
  if (read.shape.kind === 'object') {
    return {
      presence: 'present',
      closed: read.closed,
      properties: propertiesFromShape(read.shape),
      shape: read.shape,
    };
  }
  return { presence: 'present', closed: false, properties: [], shape: read.shape };
}

function propertiesFromShape(shape: InferredTypeShape): RequestProperty[] {
  return (shape.properties ?? []).map((property) =>
    property.shape.kind === 'literal'
      ? { name: property.name, valueKind: 'literal', literal: property.shape.literal }
      : { name: property.name, valueKind: 'non-literal' },
  );
}

function readObject(
  object: ObjectLiteralExpression,
  seen: Set<string>,
  depth: number,
): RequestBodyInfo {
  let closed = true;
  const properties: RequestProperty[] = [];
  for (const property of object.getProperties()) {
    if (Node.isSpreadAssignment(property)) {
      closed = false;
      continue;
    }
    if (Node.isShorthandPropertyAssignment(property)) {
      properties.push({ name: property.getName(), valueKind: 'non-literal' });
      continue;
    }
    if (!Node.isPropertyAssignment(property)) {
      closed = false;
      continue;
    }
    const nameNode = property.getNameNode();
    let name = property.getName();
    if (Node.isComputedPropertyName(nameNode)) {
      const computed = resolveConstString(nameNode.getExpression(), seen, depth);
      if (computed === undefined) {
        closed = false;
        continue;
      }
      name = computed;
    }
    const initializer = property.getInitializer();
    if (!initializer) continue;
    properties.push({ name, ...readValue(initializer, seen, depth) });
  }
  const literal = { presence: 'present' as const, closed, properties };
  const typed = readExpressionShape(object);
  if (typed.shape.kind !== 'object') return { ...literal, shape: typed.shape };
  return { presence: 'present', closed: typed.closed, properties, shape: typed.shape };
}

function readValue(
  expression: Expression,
  seen: Set<string>,
  depth: number,
): Pick<RequestProperty, 'valueKind' | 'literal'> {
  const current = unwrapExpression(expression);
  if (Node.isStringLiteral(current) || Node.isNoSubstitutionTemplateLiteral(current)) {
    return { valueKind: 'literal', literal: current.getLiteralText() };
  }
  if (Node.isNumericLiteral(current))
    return { valueKind: 'literal', literal: Number(current.getText()) };
  if (current.getKind() === SyntaxKind.TrueKeyword) return { valueKind: 'literal', literal: true };
  if (current.getKind() === SyntaxKind.FalseKeyword)
    return { valueKind: 'literal', literal: false };
  if (current.getKind() === SyntaxKind.NullKeyword) return { valueKind: 'literal', literal: null };
  if (Node.isIdentifier(current)) {
    const constant = resolveConstString(current, seen, depth);
    if (constant !== undefined) return { valueKind: 'literal', literal: constant };
  }
  return { valueKind: 'non-literal' };
}

function isJsonStringify(call: { getExpression(): Expression }): boolean {
  const callee = unwrapExpression(call.getExpression());
  return (
    Node.isPropertyAccessExpression(callee) &&
    callee.getName() === 'stringify' &&
    callee.getExpression().getText() === 'JSON'
  );
}
