import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  Node,
  SyntaxKind,
  type Expression,
  type SourceFile,
} from 'ts-morph';
import { openFrontendProject, relativePosix } from './project.js';
import type { AnalyzeOptions } from './types.js';

export const FRONTEND_RULE_OBSERVATION_KINDS = [
  'ui-disabled-action',
  'ui-hidden-action',
  'ui-readonly-field',
  'ui-loading-guard',
  'ui-role-check',
  'ui-permission-check',
  'form-required-field',
  'form-empty-check',
  'form-length-bound',
  'form-numeric-bound',
  'form-schema-constraint',
  'workflow-early-return',
  'workflow-conditional-call',
  'unresolved-comment-claim',
] as const;

export type FrontendRuleObservationKind = (typeof FRONTEND_RULE_OBSERVATION_KINDS)[number];

export interface FrontendRuleObservation {
  readonly id: string;
  readonly kind: FrontendRuleObservationKind;
  /** Suggested docs category hint — normalizer maps to BusinessRuleCategory. */
  readonly categoryHint:
    | 'validation'
    | 'authorization'
    | 'workflow-prerequisite'
    | 'other'
    | 'unresolved';
  readonly classification: 'observed' | 'inferred' | 'unresolved';
  readonly confidence: 'high' | 'medium' | 'low' | 'unknown';
  readonly description: string;
  readonly conditionText: string;
  readonly file: string;
  readonly symbolName: string | null;
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
  readonly sourceFileHash: string;
  readonly contentHash: string;
  readonly evidenceText: string;
  readonly limitations: readonly string[];
  /** True when this is a presentational/loading guard, not a business invariant. */
  readonly presentationalGuard: boolean;
}

export interface FrontendRuleObservationResult {
  readonly observations: readonly FrontendRuleObservation[];
  readonly filesAnalyzed: number;
}

const LOADING_RE = /\b(loading|isLoading|busy|pending|isPending|isSubmitting|submitting)\b/;
const ROLE_RE = /\b(role|roles|isAdmin|isAuthor|canPublish|canEdit|canDelete|permission|permissions|hasRole)\b/i;
const EMPTY_RE = /\b(trim\(\)|length\s*===?\s*0|!?\w+\.trim\(\))/;
const REQUIRED_RE = /\b(required|isRequired)\b/i;

/**
 * Deterministic static frontend rule observations from React/TSX.
 * Does not execute code. Comments that claim rules are recorded as unresolved
 * claims (negative-control friendly) and never as observed business invariants.
 */
export function extractFrontendRuleObservations(
  options: AnalyzeOptions,
): FrontendRuleObservationResult {
  const { project, files, fileHashesByPath } = openFrontendProject(options);
  const observations: FrontendRuleObservation[] = [];

  for (const abs of files) {
    const sf = project.getSourceFile(abs);
    if (!sf) continue;
    const rel = relativePosix(options.frontendRoot, abs);
    const fileHash = fileHashesByPath.get(path.resolve(abs)) ?? '';
    collectFromSourceFile(sf, rel, fileHash, observations);
  }

  observations.sort((a, b) => a.id.localeCompare(b.id));
  return { observations, filesAnalyzed: files.length };
}

function collectFromSourceFile(
  sf: SourceFile,
  file: string,
  sourceFileHash: string,
  out: FrontendRuleObservation[],
): void {
  // Comment claims — unresolved, never observed invariants.
  for (const range of sf.getDescendantsOfKind(SyntaxKind.SingleLineCommentTrivia)) {
    const text = range.getText();
    if (/business\s*rule|must\s+not|always\s+require/i.test(text)) {
      pushObservation(out, {
        kind: 'unresolved-comment-claim',
        categoryHint: 'unresolved',
        classification: 'unresolved',
        confidence: 'unknown',
        description: 'Source comment claims a business rule without executable evidence.',
        conditionText: text.replace(/^\/\//, '').trim(),
        file,
        symbolName: null,
        node: range,
        sourceFileHash,
        evidenceText: text,
        limitations: ['Comments are untrusted and do not establish implementation behavior.'],
        presentationalGuard: false,
      });
    }
  }

  for (const attr of sf.getDescendantsOfKind(SyntaxKind.JsxAttribute)) {
    const name = attr.getNameNode().getText();
    const init = attr.getInitializer();
    if (!init || !Node.isJsxExpression(init)) continue;
    const expr = init.getExpression();
    if (!expr) continue;
    const cond = expr.getText();
    if (isTrivialLiteralGuard(expr)) continue;

    const enclosing = nearestSymbolName(attr);
    const loadingOnly = LOADING_RE.test(cond) && !ROLE_RE.test(cond) && !EMPTY_RE.test(cond) && !/\bcan[A-Z]/.test(cond);
    const loading = LOADING_RE.test(cond);
    const roleLike = ROLE_RE.test(cond);

    if (name === 'disabled' || name === 'aria-disabled') {
      pushObservation(out, {
        kind: loadingOnly
          ? 'ui-loading-guard'
          : roleLike
            ? 'ui-role-check'
            : 'ui-disabled-action',
        categoryHint: loadingOnly
          ? 'workflow-prerequisite'
          : roleLike
            ? 'authorization'
            : 'other',
        classification: 'observed',
        confidence: loadingOnly || roleLike ? 'high' : 'medium',
        description: loadingOnly
          ? 'UI disables an action while a loading/submission flag is true.'
          : roleLike
            ? 'UI disables an action based on a role/permission expression.'
            : 'UI disables an action based on a conditional expression.',
        conditionText: cond,
        file,
        symbolName: enclosing,
        node: attr,
        sourceFileHash,
        evidenceText: attr.getText(),
        limitations: [
          'UI restriction is not proof of backend enforcement.',
          ...(loadingOnly || loading
            ? ['Loading/submission guards are interaction restrictions, not business invariants.']
            : []),
        ],
        presentationalGuard: loadingOnly,
      });
    } else if (name === 'hidden') {
      pushObservation(out, {
        kind: 'ui-hidden-action',
        categoryHint: roleLike ? 'authorization' : 'other',
        classification: 'observed',
        confidence: 'medium',
        description: 'UI hides an element based on a conditional expression.',
        conditionText: cond,
        file,
        symbolName: enclosing,
        node: attr,
        sourceFileHash,
        evidenceText: attr.getText(),
        limitations: ['Hidden UI is not proof of backend enforcement.'],
        presentationalGuard: loading,
      });
    } else if (name === 'readOnly') {
      pushObservation(out, {
        kind: 'ui-readonly-field',
        categoryHint: 'other',
        classification: 'observed',
        confidence: 'medium',
        description: 'UI marks a field read-only based on a conditional expression.',
        conditionText: cond,
        file,
        symbolName: enclosing,
        node: attr,
        sourceFileHash,
        evidenceText: attr.getText(),
        limitations: ['Read-only UI is not proof of backend enforcement.'],
        presentationalGuard: false,
      });
    }
  }

  // Conditional rendering: {cond && <Button...>} / {cond ? ... : null}
  for (const bin of sf.getDescendantsOfKind(SyntaxKind.BinaryExpression)) {
    if (bin.getOperatorToken().getKind() !== SyntaxKind.AmpersandAmpersandToken) continue;
    let right: Node = bin.getRight();
    while (Node.isParenthesizedExpression(right)) right = right.getExpression();
    if (!Node.isJsxElement(right) && !Node.isJsxSelfClosingElement(right) && !Node.isJsxFragment(right)) {
      continue;
    }
    const left = bin.getLeft();
    const cond = left.getText();
    if (isTrivialLiteralGuard(left)) continue;
    pushObservation(out, {
      kind: ROLE_RE.test(cond) ? 'ui-permission-check' : 'ui-hidden-action',
      categoryHint: ROLE_RE.test(cond) ? 'authorization' : 'other',
      classification: 'observed',
      confidence: 'medium',
      description: 'Conditional JSX render gates UI on an expression.',
      conditionText: cond,
      file,
      symbolName: nearestSymbolName(bin),
      node: bin,
      sourceFileHash,
      evidenceText: bin.getText().slice(0, 240),
      limitations: ['Conditional render is not proof of backend enforcement.'],
      presentationalGuard: LOADING_RE.test(cond),
    });
  }

  // Early returns / empty checks in functions
  for (const stmt of sf.getDescendantsOfKind(SyntaxKind.IfStatement)) {
    const thenStmt = stmt.getThenStatement();
    const isReturn =
      Node.isReturnStatement(thenStmt) ||
      (Node.isBlock(thenStmt) &&
        thenStmt.getStatements().length === 1 &&
        Node.isReturnStatement(thenStmt.getStatements()[0]!));
    if (!isReturn) continue;
    const cond = stmt.getExpression().getText();
    const enclosing = nearestSymbolName(stmt);
    if (EMPTY_RE.test(cond) || /![\w.]+/.test(cond)) {
      pushObservation(out, {
        kind: EMPTY_RE.test(cond) ? 'form-empty-check' : 'workflow-early-return',
        categoryHint: EMPTY_RE.test(cond) ? 'validation' : 'workflow-prerequisite',
        classification: 'observed',
        confidence: 'high',
        description: EMPTY_RE.test(cond)
          ? 'Early return rejects empty/whitespace input.'
          : 'Early return guards workflow continuation.',
        conditionText: cond,
        file,
        symbolName: enclosing,
        node: stmt,
        sourceFileHash,
        evidenceText: stmt.getText().slice(0, 240),
        limitations: ['Client-side guard is not proof of backend enforcement.'],
        presentationalGuard: false,
      });
    }
    if (REQUIRED_RE.test(cond)) {
      pushObservation(out, {
        kind: 'form-required-field',
        categoryHint: 'validation',
        classification: 'observed',
        confidence: 'medium',
        description: 'Conditional check references a required-field style predicate.',
        conditionText: cond,
        file,
        symbolName: enclosing,
        node: stmt,
        sourceFileHash,
        evidenceText: stmt.getText().slice(0, 240),
        limitations: ['Required-field naming is heuristic.'],
        presentationalGuard: false,
      });
    }
  }

  // Zod-like chained constraints: z.string().min(1).max(10) / .email() / .refine(...)
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const text = call.getText();
    if (!/\bz\s*\.\s*string\s*\(/.test(text) && !/\bz\s*\.\s*number\s*\(/.test(text)) continue;
    const chain = text;
    const hasBound = /\.min\s*\(/.test(chain) || /\.max\s*\(/.test(chain) || /\.nonempty\s*\(/.test(chain);
    const hasSchemaOp =
      /\.email\s*\(/.test(chain) || /\.url\s*\(/.test(chain) || /\.refine\s*\(/.test(chain);
    if (!hasBound && !hasSchemaOp) continue;

    const kind: FrontendRuleObservationKind = hasBound
      ? /\bz\s*\.\s*number/.test(chain)
        ? 'form-numeric-bound'
        : 'form-length-bound'
      : 'form-schema-constraint';
    const propName = zodPropertyName(call);
    const constraintSummary = summarizeZodConstraint(chain);
    pushObservation(out, {
      kind,
      categoryHint: 'validation',
      classification: 'observed',
      confidence: 'high',
      description: propName
        ? `Zod schema declares ${propName} constraint (${constraintSummary}).`
        : `Zod schema declares a field constraint (${constraintSummary}).`,
      conditionText: chain.slice(0, 200),
      file,
      symbolName: nearestSymbolName(call) ?? propName,
      node: call,
      sourceFileHash,
      evidenceText: chain.slice(0, 240),
      limitations: [
        'Schema declaration does not prove runtime parse/enforce unless call sites are linked.',
        'Frontend observation; does not establish backend enforcement.',
      ],
      presentationalGuard: false,
    });
  }

  // Role/admin helper calls: isAdmin(user), hasRole(...), isAuthor(...)
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const expr = call.getExpression();
    const name = Node.isIdentifier(expr)
      ? expr.getText()
      : Node.isPropertyAccessExpression(expr)
        ? expr.getName()
        : '';
    if (!/^(isAdmin|isAuthor|hasRole|canPublish|canEdit|canDelete)$/.test(name)) continue;
    pushObservation(out, {
      kind: 'ui-role-check',
      categoryHint: 'authorization',
      classification: 'observed',
      confidence: 'medium',
      description: `UI authorization helper call ${name}(...).`,
      conditionText: call.getText().slice(0, 200),
      file,
      symbolName: nearestSymbolName(call),
      node: call,
      sourceFileHash,
      evidenceText: call.getText().slice(0, 240),
      limitations: [
        'UI authorization helper is not proof of backend enforcement.',
        'Helper body / role resolution may be unresolved.',
      ],
      presentationalGuard: false,
    });
  }

  // Object-literal role flags passed into helpers: { isAdmin: admin, ... }
  for (const prop of sf.getDescendantsOfKind(SyntaxKind.PropertyAssignment)) {
    const name = prop.getNameNode().getText().replace(/['"]/g, '');
    if (!/^(isAdmin|isAuthor|canPublish|canEdit|canDelete|hasRole)$/.test(name)) continue;
    const init = prop.getInitializer();
    if (!init || isTrivialLiteralGuard(init)) continue;
    pushObservation(out, {
      kind: 'ui-permission-check',
      categoryHint: 'authorization',
      classification: 'observed',
      confidence: 'medium',
      description: `UI passes ${name} authorization flag into an action/helper binding.`,
      conditionText: prop.getText().slice(0, 200),
      file,
      symbolName: nearestSymbolName(prop),
      node: prop,
      sourceFileHash,
      evidenceText: prop.getText().slice(0, 240),
      limitations: [
        'Authorization flag binding is not proof of backend enforcement.',
      ],
      presentationalGuard: false,
    });
  }
}

function zodPropertyName(call: {
  getFirstAncestorByKind(kind: SyntaxKind): Node | undefined;
}): string | null {
  const prop = call.getFirstAncestorByKind(SyntaxKind.PropertyAssignment);
  if (!prop || !Node.isPropertyAssignment(prop)) return null;
  return prop.getNameNode().getText().replace(/['"]/g, '') || null;
}

function summarizeZodConstraint(chain: string): string {
  const parts: string[] = [];
  const min = /\.min\s*\(\s*([^),]+)/.exec(chain);
  const max = /\.max\s*\(\s*([^),]+)/.exec(chain);
  if (min) parts.push(`min=${min[1]!.trim()}`);
  if (max) parts.push(`max=${max[1]!.trim()}`);
  if (/\.email\s*\(/.test(chain)) parts.push('email');
  if (/\.url\s*\(/.test(chain)) parts.push('url');
  if (/\.refine\s*\(/.test(chain)) parts.push('refine');
  if (/\.nonempty\s*\(/.test(chain)) parts.push('nonempty');
  if (/\.trim\s*\(/.test(chain)) parts.push('trim');
  return parts.length > 0 ? parts.join(', ') : 'schema';
}

function pushObservation(
  out: FrontendRuleObservation[],
  input: {
    kind: FrontendRuleObservationKind;
    categoryHint: FrontendRuleObservation['categoryHint'];
    classification: FrontendRuleObservation['classification'];
    confidence: FrontendRuleObservation['confidence'];
    description: string;
    conditionText: string;
    file: string;
    symbolName: string | null;
    node: { getStartLineNumber(): number; getStart(): number; getEnd(): number; getSourceFile(): SourceFile };
    sourceFileHash: string;
    evidenceText: string;
    limitations: readonly string[];
    presentationalGuard: boolean;
  },
): void {
  const sf = input.node.getSourceFile();
  const start = sf.getLineAndColumnAtPos(input.node.getStart());
  const end = sf.getLineAndColumnAtPos(input.node.getEnd());
  const contentHash = sha256(input.evidenceText);
  const id = `fe-obs:${sha256(
    [input.kind, input.file, input.symbolName ?? '', input.conditionText, contentHash].join('\0'),
  ).slice(0, 16)}`;
  out.push({
    id,
    kind: input.kind,
    categoryHint: input.categoryHint,
    classification: input.classification,
    confidence: input.confidence,
    description: input.description,
    conditionText: input.conditionText,
    file: input.file,
    symbolName: input.symbolName,
    startLine: start.line,
    startColumn: start.column,
    endLine: end.line,
    endColumn: end.column,
    sourceFileHash: input.sourceFileHash,
    contentHash,
    evidenceText: input.evidenceText,
    limitations: input.limitations,
    presentationalGuard: input.presentationalGuard,
  });
}

function nearestSymbolName(node: { getFirstAncestorByKind(kind: SyntaxKind): Node | undefined }): string | null {
  const fn =
    node.getFirstAncestorByKind(SyntaxKind.FunctionDeclaration) ??
    node.getFirstAncestorByKind(SyntaxKind.FunctionExpression) ??
    node.getFirstAncestorByKind(SyntaxKind.ArrowFunction) ??
    node.getFirstAncestorByKind(SyntaxKind.MethodDeclaration);
  if (!fn) return null;
  if (Node.isFunctionDeclaration(fn) || Node.isMethodDeclaration(fn)) {
    return fn.getName() ?? null;
  }
  const parent = fn.getParent();
  if (Node.isVariableDeclaration(parent)) return parent.getName();
  return null;
}

function isTrivialLiteralGuard(expr: Expression): boolean {
  let current: Expression = expr;
  while (Node.isAsExpression(current) || Node.isSatisfiesExpression(current)) {
    current = current.getExpression();
  }
  if (Node.isParenthesizedExpression(current)) {
    return isTrivialLiteralGuard(current.getExpression());
  }
  return (
    Node.isTrueLiteral(current) ||
    Node.isFalseLiteral(current) ||
    Node.isNullLiteral(current) ||
    Node.isStringLiteral(current) ||
    Node.isNumericLiteral(current)
  );
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
