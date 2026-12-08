import type { TestFrameworkId } from './types.js';
import type { StaticValidationFinding, StaticValidationResult } from './generation-types.js';

/**
 * Bounded static validation of deterministic proposals.
 * Distinguishes schema/syntax/structural from unavailable compilation and runtime.
 * Parsing generated source as data is permitted; execution is forbidden.
 */
export function validateDeterministicProposalSyntax(input: {
  readonly framework: TestFrameworkId;
  readonly content: string;
  readonly requiredAssertionSubstring?: string;
}): StaticValidationResult {
  const findings: StaticValidationFinding[] = [];

  if (!input.content.trim()) {
    findings.push({
      code: 'EMPTY_CONTENT',
      severity: 'error',
      message: 'Proposed content is empty',
      category: 'structural',
    });
  }

  if (input.framework === 'vitest' || input.framework === 'jest') {
    if (!/\b(describe|it|test)\s*\(/.test(input.content)) {
      findings.push({
        code: 'MISSING_TEST_DECLARATION',
        severity: 'error',
        message: 'Missing Vitest/Jest test declaration',
        category: 'syntax',
      });
    }
    if (!/\bexpect\s*\(/.test(input.content)) {
      findings.push({
        code: 'MISSING_EXPECT',
        severity: 'error',
        message: 'Missing expect() assertion',
        category: 'structural',
      });
    }
    // Naive balanced-brace check
    if (!bracesBalanced(input.content)) {
      findings.push({
        code: 'UNBALANCED_BRACES',
        severity: 'error',
        message: 'Unbalanced braces in proposed TypeScript',
        category: 'syntax',
      });
    }
  }

  if (input.framework === 'xunit') {
    if (!/\[Fact\]|\[Theory\]/.test(input.content)) {
      findings.push({
        code: 'MISSING_XUNIT_ATTR',
        severity: 'error',
        message: 'Missing xUnit Fact/Theory attribute',
        category: 'syntax',
      });
    }
    if (!/\bAssert\./.test(input.content)) {
      findings.push({
        code: 'MISSING_ASSERT',
        severity: 'error',
        message: 'Missing Assert.* assertion',
        category: 'structural',
      });
    }
    if (!bracesBalanced(input.content)) {
      findings.push({
        code: 'UNBALANCED_BRACES',
        severity: 'error',
        message: 'Unbalanced braces in proposed C#',
        category: 'syntax',
      });
    }
  }

  if (
    input.requiredAssertionSubstring &&
    !input.content.includes(input.requiredAssertionSubstring.replace(/^"|"$/g, ''))
  ) {
    // expected may be quoted differently — check loose
    const token = input.requiredAssertionSubstring.replace(/^"|"$/g, '');
    if (token && !input.content.includes(token)) {
      findings.push({
        code: 'REQUIRED_ASSERTION_ABSENT',
        severity: 'error',
        message: `Required assertion outcome not found: ${token}`,
        category: 'structural',
      });
    }
  }

  const syntaxErrors = findings.filter((f) => f.category === 'syntax' || f.category === 'structural');
  const passed = syntaxErrors.filter((f) => f.severity === 'error').length === 0;

  return {
    schemaValid: true,
    syntaxValid: findings.some((f) => f.category === 'syntax' && f.severity === 'error')
      ? false
      : true,
    structuralValid: findings.some((f) => f.category === 'structural' && f.severity === 'error')
      ? false
      : true,
    semanticTypeValidated: false,
    compilationValidated: false,
    runtimeExecuted: false,
    findings,
    passed,
  };
}

function bracesBalanced(content: string): boolean {
  let n = 0;
  for (const ch of content) {
    if (ch === '{') n += 1;
    if (ch === '}') n -= 1;
    if (n < 0) return false;
  }
  return n === 0;
}
