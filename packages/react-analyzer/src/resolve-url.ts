import { Node, SyntaxKind, type Expression, type Type } from 'ts-morph';
import { resolveConstString, unwrapExpression } from './bindings.js';
import type { QueryArgument } from './types.js';

/** Finite route sets larger than this stay unresolved instead of being expanded. */
export const ROUTE_EXPANSION_LIMIT = 32;

type Part =
  | { type: 'static'; value: string }
  | { type: 'param'; name: string }
  | { type: 'alts'; values: string[] };
type PartsResult = Part[] | { error: string };

const SENSITIVE_QUERY =
  /token|secret|password|passwd|api[-_]?key|authorization|auth|credential|signature/i;

export interface ResolvedUrl {
  path: string;
  paths: string[];
  query: QueryArgument[];
}

export function resolveUrl(
  expression: Expression,
  baseURL?: string | null,
): ResolvedUrl | { error: string } {
  const parts = expressionToParts(expression, new Set(), 0);
  if ('error' in parts) return parts;
  const expanded = expandParts(parts);
  if ('error' in expanded) return expanded;
  const paths: string[] = [];
  let query: QueryArgument[] = [];
  for (const rawPart of expanded) {
    let raw = rawPart;
    if (baseURL && !/^https?:\/\//i.test(raw)) {
      raw = `${baseURL.replace(/\/+$/, '')}/${raw.replace(/^\/+/, '')}`;
    }
    const split = splitQuery(raw);
    const path = normalizePath(split.path);
    if (!path || path === '/') {
      return { error: 'URL expression did not resolve to an API path.' };
    }
    if (paths.length === 0) query = split.query;
    paths.push(path);
  }
  const unique = [...new Set(paths)];
  if (unique.length > ROUTE_EXPANSION_LIMIT) {
    return { error: expansionLimitMessage() };
  }
  const path = unique.length === 1 ? unique[0]! : unique.join(' | ');
  return { path, paths: unique, query };
}

function expansionLimitMessage(): string {
  return `Route alternatives exceed the expansion limit of ${ROUTE_EXPANSION_LIMIT}.`;
}

function expandParts(parts: Part[]): string[] | { error: string } {
  let values = [''];
  for (const part of parts) {
    const choices =
      part.type === 'static'
        ? [part.value]
        : part.type === 'param'
          ? [`{${sanitizeParam(part.name)}}`]
          : part.values;
    if (values.length * choices.length > ROUTE_EXPANSION_LIMIT)
      return { error: expansionLimitMessage() };
    const next: string[] = [];
    for (const prefix of values) {
      for (const choice of choices) next.push(prefix + choice);
    }
    values = next;
  }
  return values;
}

function stringLiteralAlts(expression: Expression): string[] | 'limit' | null {
  let type: Type;
  try {
    type = expression.getType();
  } catch {
    return null;
  }
  const parts = type.isUnion() ? type.getUnionTypes() : [type];
  if (parts.length === 0 || parts.some((part) => part.isUndefined() || part.isNull())) return null;
  const values: string[] = [];
  for (const part of parts) {
    if (!part.isStringLiteral()) return null;
    const value = part.getLiteralValue();
    if (typeof value !== 'string') return null;
    values.push(value);
  }
  const unique = [...new Set(values)];
  if (unique.length === 0) return null;
  if (unique.length > ROUTE_EXPANSION_LIMIT) return 'limit';
  return unique;
}

function expressionToParts(expression: Expression, seen: Set<string>, depth: number): PartsResult {
  if (depth > 8) return { error: 'URL expression is nested too deeply to resolve statically.' };
  const current = unwrapExpression(expression);
  if (Node.isStringLiteral(current) || Node.isNoSubstitutionTemplateLiteral(current)) {
    return [{ type: 'static', value: current.getLiteralText() }];
  }
  if (Node.isNumericLiteral(current)) return [{ type: 'static', value: current.getText() }];
  if (Node.isTemplateExpression(current)) {
    const parts: Part[] = [];
    const head = current.getHead().getLiteralText();
    if (head) parts.push({ type: 'static', value: head });
    for (const span of current.getTemplateSpans()) {
      const inner = expressionToParts(span.getExpression(), seen, depth + 1);
      if ('error' in inner) return inner;
      parts.push(...inner);
      const literal = span.getLiteral().getLiteralText();
      if (literal) parts.push({ type: 'static', value: literal });
    }
    return parts;
  }
  if (
    Node.isBinaryExpression(current) &&
    current.getOperatorToken().getKind() === SyntaxKind.PlusToken
  ) {
    const left = expressionToParts(current.getLeft(), seen, depth + 1);
    if ('error' in left) return left;
    const right = expressionToParts(current.getRight(), seen, depth + 1);
    if ('error' in right) return right;
    return [...left, ...right];
  }
  if (Node.isIdentifier(current)) return identifierPart(current, seen, depth);
  if (Node.isPropertyAccessExpression(current) || Node.isElementAccessExpression(current)) {
    const alternatives = stringLiteralAlts(current);
    if (alternatives === 'limit') return { error: expansionLimitMessage() };
    if (alternatives) return [{ type: 'alts', values: alternatives }];
    if (Node.isPropertyAccessExpression(current)) {
      return [{ type: 'param', name: current.getText().replace(/\s+/g, '') }];
    }
    return {
      error: 'URL element access is not a finite set of string literals, so it was not guessed.',
    };
  }
  if (Node.isConditionalExpression(current)) {
    const whenTrue = expressionToParts(current.getWhenTrue(), seen, depth + 1);
    if ('error' in whenTrue) return whenTrue;
    const whenFalse = expressionToParts(current.getWhenFalse(), seen, depth + 1);
    if ('error' in whenFalse) return whenFalse;
    const left = expandParts(whenTrue);
    if ('error' in left) return left;
    const right = expandParts(whenFalse);
    if ('error' in right) return right;
    const values = [...new Set([...left, ...right])];
    if (values.length > ROUTE_EXPANSION_LIMIT) return { error: expansionLimitMessage() };
    return [{ type: 'alts', values }];
  }
  if (
    Node.isCallExpression(current) ||
    Node.isNewExpression(current) ||
    Node.isTaggedTemplateExpression(current)
  ) {
    return { error: `URL expression is dynamic (${current.getKindName()}) and was not evaluated.` };
  }
  return { error: `URL expression (${current.getKindName()}) is not statically resolvable.` };
}

function identifierPart(
  identifier: Expression & { getText(): string },
  seen: Set<string>,
  depth: number,
): PartsResult {
  if (!Node.isIdentifier(identifier)) return { error: 'URL identifier could not be resolved.' };
  const constant = resolveConstString(identifier, seen, depth);
  if (constant !== undefined) return [{ type: 'static', value: constant }];
  const alternatives = stringLiteralAlts(identifier);
  if (alternatives === 'limit') return { error: expansionLimitMessage() };
  if (alternatives) return [{ type: 'alts', values: alternatives }];
  // A binding that is not a finite string set is one template hole. Its runtime value is not substituted.
  return [{ type: 'param', name: identifier.getText() }];
}

function splitQuery(url: string): { path: string; query: QueryArgument[] } {
  const withoutHash = url.split('#')[0] ?? url;
  const separator = withoutHash.indexOf('?');
  const path = separator === -1 ? withoutHash : withoutHash.slice(0, separator);
  const queryText = separator === -1 ? '' : withoutHash.slice(separator + 1);
  if (!queryText) return { path, query: [] };
  const query: QueryArgument[] = [];
  for (const part of queryText.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const rawName = eq === -1 ? part : part.slice(0, eq);
    const rawValue = eq === -1 ? '' : part.slice(eq + 1);
    const name = safeDecode(rawName);
    if (!name) continue;
    if (SENSITIVE_QUERY.test(name) || name.includes('{') || rawValue.includes('{')) {
      query.push({ name, valueKind: 'non-literal' });
      continue;
    }
    query.push({ name, valueKind: 'literal', literal: safeDecode(rawValue) });
  }
  return { path, query };
}

export function normalizePath(input: string): string {
  let value = input.trim();
  if (/^https?:\/\//i.test(value) && !value.includes('{')) {
    try {
      value = new URL(value).pathname;
    } catch {
      value = value.replace(/^https?:\/\/[^/]+/i, '');
    }
  } else {
    value = value.replace(/^https?:\/\/[^/]+/i, '');
  }
  value = value.replace(/\/{2,}/g, '/');
  if (!value.startsWith('/')) value = `/${value}`;
  if (value.length > 1 && value.endsWith('/')) value = value.slice(0, -1);
  return value
    .split('/')
    .map((segment) => (segment.includes('{') ? segment : safeDecode(segment)))
    .join('/');
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function sanitizeParam(name: string): string {
  const cleaned = name.replace(/[{}]/g, '').trim();
  return cleaned.length > 0 ? cleaned : 'param';
}
