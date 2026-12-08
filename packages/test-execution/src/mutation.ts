import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { contentHash } from './hash.js';
import type {
  MutationCandidate,
  MutationEffectivenessSummary,
  MutationExecutionResult,
  MutationOperator,
  MutationOutcome,
} from './types.js';

export function selectTypeScriptMutationCandidates(input: {
  readonly workspaceRoot: string;
  readonly projectRelativePath: string;
  readonly relatedBusinessRuleId?: string;
  readonly relatedScenarioId?: string;
  readonly selectedTests: readonly string[];
}): MutationCandidate[] {
  const abs = path.resolve(input.workspaceRoot, input.projectRelativePath);
  const text = fs.readFileSync(abs, 'utf8');
  const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.ES2022, true);
  const originalSourceHash = contentHash(text);
  const candidates: MutationCandidate[] = [];
  let counter = 0;

  const push = (
    operator: MutationOperator,
    node: ts.Node,
    originalExpression: string,
    mutatedExpression: string,
    relatedSymbol?: string,
  ) => {
    counter += 1;
    candidates.push({
      id: `mut:${input.projectRelativePath}:${operator}:${counter}`,
      projectRelativePath: input.projectRelativePath,
      operator,
      originalExpression,
      mutatedExpression,
      originalSourceHash,
      startOffset: node.getStart(sf),
      endOffset: node.getEnd(),
      relatedSymbol,
      relatedBusinessRuleId: input.relatedBusinessRuleId,
      relatedScenarioId: input.relatedScenarioId,
      selectedTests: input.selectedTests,
      provenance: 'typescript-ast',
    });
  };

  const visit = (node: ts.Node) => {
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      const left = node.left.getText(sf);
      const right = node.right.getText(sf);
      const full = node.getText(sf);
      if (op === ts.SyntaxKind.GreaterThanEqualsToken) {
        push('BOUNDARY_GTE_TO_GT', node, full, `${left} > ${right}`);
      } else if (op === ts.SyntaxKind.GreaterThanToken) {
        push('BOUNDARY_GT_TO_GTE', node, full, `${left} >= ${right}`);
      } else if (op === ts.SyntaxKind.LessThanEqualsToken) {
        push('BOUNDARY_LTE_TO_LT', node, full, `${left} < ${right}`);
      } else if (op === ts.SyntaxKind.LessThanToken) {
        push('BOUNDARY_LT_TO_LTE', node, full, `${left} <= ${right}`);
      } else if (op === ts.SyntaxKind.EqualsEqualsEqualsToken) {
        push('EQUALITY_TO_INEQUALITY', node, full, `${left} !== ${right}`);
        if (ts.isStringLiteral(node.right) || ts.isStringLiteral(node.left)) {
          push('STATE_COMPARISON_FLIP', node, full, `${left} !== ${right}`);
        }
      } else if (op === ts.SyntaxKind.ExclamationEqualsEqualsToken) {
        push('INEQUALITY_TO_EQUALITY', node, full, `${left} === ${right}`);
      } else if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
        push('LOGICAL_AND_OR_SWAP', node, full, `${left} || ${right}`);
      } else if (op === ts.SyntaxKind.BarBarToken) {
        push('LOGICAL_AND_OR_SWAP', node, full, `${left} && ${right}`);
      }
    }

    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
      push('BOOLEAN_NEGATION', node, node.getText(sf), node.operand.getText(sf));
    }

    if (node.kind === ts.SyntaxKind.TrueKeyword) {
      push('BOOLEAN_LITERAL_FLIP', node, 'true', 'false');
    }
    if (node.kind === ts.SyntaxKind.FalseKeyword) {
      push('BOOLEAN_LITERAL_FLIP', node, 'false', 'true');
    }

    if (ts.isNumericLiteral(node)) {
      const value = Number(node.text);
      if (Number.isFinite(value)) {
        push('NUMERIC_LITERAL_PLUS_ONE', node, node.text, String(value + 1));
        push('NUMERIC_LITERAL_MINUS_ONE', node, node.text, String(value - 1));
      }
    }

    // Negate boolean return of simple `return <expr>` where expr is identifier/binary
    if (ts.isReturnStatement(node) && node.expression && !ts.isPrefixUnaryExpression(node.expression)) {
      const expr = node.expression.getText(sf);
      if (ts.isIdentifier(node.expression) || ts.isBinaryExpression(node.expression)) {
        push('BOOLEAN_NEGATION', node.expression, expr, `!(${expr})`);
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return candidates;
}

export function applyMutationToContent(content: string, candidate: MutationCandidate): string {
  return (
    content.slice(0, candidate.startOffset) +
    candidate.mutatedExpression +
    content.slice(candidate.endOffset)
  );
}

export function applyMutationInWorkspace(input: {
  readonly workspaceRoot: string;
  readonly candidate: MutationCandidate;
}): void {
  const abs = path.resolve(input.workspaceRoot, input.candidate.projectRelativePath);
  const content = fs.readFileSync(abs, 'utf8');
  if (contentHash(content) !== input.candidate.originalSourceHash) {
    throw new Error('Mutation base hash mismatch — refusing to apply');
  }
  // Verify original expression at offsets
  const slice = content.slice(input.candidate.startOffset, input.candidate.endOffset);
  if (slice !== input.candidate.originalExpression) {
    throw new Error('Mutation original expression mismatch — refusing to apply');
  }
  fs.writeFileSync(abs, applyMutationToContent(content, input.candidate), 'utf8');
}

export function classifyMutationOutcome(input: {
  readonly baselinePassed: boolean;
  readonly mutantCompiled: boolean | 'not-attempted';
  readonly timedOut?: boolean;
  readonly executed: boolean;
  readonly relevantFailureObserved: boolean;
  readonly possiblyEquivalent?: boolean;
  readonly invalid?: boolean;
}): MutationOutcome {
  if (input.invalid) return 'INVALID_MUTANT';
  if (!input.baselinePassed) return 'BASELINE_FAILED';
  if (input.mutantCompiled === false) return 'COMPILATION_FAILED';
  if (input.timedOut) return 'TIMED_OUT';
  if (!input.executed) return 'NOT_EXECUTED';
  if (input.possiblyEquivalent) return 'POSSIBLY_EQUIVALENT';
  if (input.relevantFailureObserved) return 'KILLED';
  if (input.mutantCompiled === true && input.executed && !input.relevantFailureObserved) {
    return 'SURVIVED';
  }
  return 'UNRESOLVED';
}

export function summarizeMutationResults(
  results: readonly MutationExecutionResult[],
  generatedCandidates: number,
  excludedReasons: readonly string[] = [],
): MutationEffectivenessSummary {
  const killed = results.filter((r) => r.outcome === 'KILLED').length;
  const survived = results.filter((r) => r.outcome === 'SURVIVED').length;
  const invalid = results.filter((r) => r.outcome === 'INVALID_MUTANT').length;
  const compilationFailures = results.filter((r) => r.outcome === 'COMPILATION_FAILED').length;
  const timeouts = results.filter((r) => r.outcome === 'TIMED_OUT').length;
  const possiblyEquivalent = results.filter((r) => r.outcome === 'POSSIBLY_EQUIVALENT').length;
  const unresolved = results.filter((r) => r.outcome === 'UNRESOLVED').length;
  const baselineFailed = results.filter((r) => r.outcome === 'BASELINE_FAILED').length;
  const executedMutants = results.filter((r) =>
    r.outcome === 'KILLED' || r.outcome === 'SURVIVED' || r.outcome === 'POSSIBLY_EQUIVALENT',
  ).length;
  const validExecutableMutants = results.filter(
    (r) =>
      r.outcome !== 'INVALID_MUTANT' &&
      r.outcome !== 'COMPILATION_FAILED' &&
      r.outcome !== 'BASELINE_FAILED' &&
      r.outcome !== 'NOT_EXECUTED',
  ).length;
  const denominator = killed + survived;
  return {
    generatedCandidates,
    validExecutableMutants,
    executedMutants,
    killed,
    survived,
    invalid,
    compilationFailures,
    timeouts,
    possiblyEquivalent,
    unresolved: unresolved + baselineFailed,
    effectiveness: denominator === 0 ? null : killed / denominator,
    denominator,
    excludedReasons: [
      ...excludedReasons,
      ...(baselineFailed > 0 ? [`${baselineFailed} baseline-failed excluded from effectiveness`] : []),
      ...(compilationFailures > 0
        ? [`${compilationFailures} compilation failures not counted as killed`]
        : []),
    ],
  };
}
