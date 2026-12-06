import type { TestFrameworkId, TestLevel } from './types.js';
import type {
  GenerationSemantics,
  ProposedFileChange,
  StaticValidationResult,
  TestGenerationProposal,
  GeneratingPlanAction,
} from './generation-types.js';
import { assessProposedPath, contentHash } from './generation-path.js';
import { validateDeterministicProposalSyntax } from './generation-validation.js';

export interface DeterministicGenerationInput {
  readonly planItemId: string;
  readonly action: GeneratingPlanAction;
  readonly framework: TestFrameworkId;
  readonly testLevel: TestLevel;
  readonly semantics: GenerationSemantics;
  readonly title: string;
  readonly scenarioIds: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly characterizationOnly: boolean;
  readonly humanReviewRequired: boolean;
  readonly existingAssertionsToPreserve?: readonly string[];
}

export function tryDeterministicGeneration(
  input: DeterministicGenerationInput,
): { readonly ok: true; readonly proposal: TestGenerationProposal } | { readonly ok: false; readonly reasons: readonly string[] } {
  const reasons = collectPrerequisiteGaps(input);
  if (reasons.length > 0) return { ok: false, reasons };

  if (input.testLevel !== 'UNIT' && input.testLevel !== 'COMPONENT' && input.testLevel !== 'CONTRACT') {
    // Integration/E2E never downgraded to enable deterministic generation.
    if (input.testLevel === 'INTEGRATION' || input.testLevel === 'END_TO_END') {
      return {
        ok: false,
        reasons: [
          `Deterministic generation does not downgrade required level ${input.testLevel}; use agent-assisted or blocked.`,
        ],
      };
    }
  }

  const framework = input.framework;
  if (framework === 'vitest' || framework === 'jest') {
    return buildTsProposal(input);
  }
  if (framework === 'xunit') {
    return buildCsProposal(input);
  }
  return { ok: false, reasons: [`Framework ${framework} has no deterministic adapter in F10.7`] };
}

function collectPrerequisiteGaps(input: DeterministicGenerationInput): string[] {
  const s = input.semantics;
  const gaps: string[] = [];
  if (!s.targetSymbol) gaps.push('Missing target symbol — do not invent signatures from names');
  if (!s.importOrNamespace) gaps.push('Missing import or namespace — do not invent paths');
  if (!s.expectedOutcome) gaps.push('Missing expected outcome — do not invent values');
  if (!s.assertionKind) gaps.push('Missing assertion kind');
  if (!s.invocationForm) gaps.push('Missing invocation form');
  const allowsEmptyInputs =
    s.assertionKind === 'toThrow' ||
    s.assertionKind === 'rejects' ||
    s.assertionKind === 'resolves' ||
    s.assertionKind === 'csharpThrow' ||
    s.assertionKind === 'csharpAsync' ||
    s.invocationForm?.includes('()') === true;
  if (
    (s.inputValues?.length ?? 0) === 0 &&
    input.action !== 'EXTEND_EXISTING' &&
    !allowsEmptyInputs
  ) {
    gaps.push('Missing input values');
  }
  if (input.action === 'EXTEND_EXISTING' || input.action === 'ADD_PARAMETER_CASE') {
    if (!s.baseFileContent) gaps.push('Missing base file content for safe edit');
    if (!s.baseFileHash) gaps.push('Missing base file hash for stale-input protection');
    if (s.baseFileContent && s.baseFileHash && contentHash(s.baseFileContent) !== s.baseFileHash) {
      gaps.push('Base file hash mismatch — STALE_INPUT');
    }
  }
  if (input.action === 'ADD_PARAMETER_CASE') {
    if (!s.parameterRow?.length) gaps.push('Missing parameter row');
    if (s.existingParameterRows?.some((row) => rowsEqual(row, s.parameterRow ?? []))) {
      gaps.push('Duplicate parameter row');
    }
  }
  return gaps;
}

function rowsEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function buildTsProposal(
  input: DeterministicGenerationInput,
): { readonly ok: true; readonly proposal: TestGenerationProposal } | { readonly ok: false; readonly reasons: readonly string[] } {
  const s = input.semantics;
  const testName = sanitizeTestName(input.title);
  const assertLine = buildTsAssertion(s);
  if ('error' in assertLine) return { ok: false, reasons: [assertLine.error] };

  let proposedContent: string;
  let operation: ProposedFileChange['operation'];
  let structuredEdit: ProposedFileChange['structuredEdit'];

  if (input.action === 'CREATE_NEW_TEST') {
    operation = 'CREATE_FILE_PROPOSAL';
    const isEach = Boolean(s.parameterRow?.length);
    if (isEach) {
      const row = formatTsRow(s.parameterRow!);
      proposedContent = [
        `import { describe, expect, ${input.framework === 'jest' ? 'test' : 'it'} } from '${input.framework === 'jest' ? '@jest/globals' : 'vitest'}';`,
        `import { ${s.targetSymbol} } from '${s.importOrNamespace}';`,
        '',
        `describe('${escapeQs(s.targetSymbol!)}', () => {`,
        `  ${input.framework === 'jest' ? 'test' : 'it'}.each([`,
        `    ${row},`,
        `  ])('${escapeQs(testName)} %#', (%args%) => {`,
        `    const actual = ${s.invocationForm};`,
        `    ${assertLine.line}`,
        `  });`,
        `});`,
        '',
      ]
        .join('\n')
        .replace('%args%', (s.parameterRow ?? []).map((_, i) => `arg${i}`).join(', '));
    } else {
      const asyncPrefix = s.asyncBehavior && s.asyncBehavior !== 'sync' ? 'async ' : '';
      const body =
        s.assertionKind === 'toThrow'
          ? `    ${assertLine.line}`
          : `    const actual = ${s.invocationForm};\n    ${assertLine.line}`;
      proposedContent = [
        `import { describe, expect, ${input.framework === 'jest' ? 'test' : 'it'} } from '${input.framework === 'jest' ? '@jest/globals' : 'vitest'}';`,
        `import { ${s.targetSymbol} } from '${s.importOrNamespace}';`,
        '',
        `describe('${escapeQs(s.targetSymbol!)}', () => {`,
        `  ${input.framework === 'jest' ? 'test' : 'it'}('${escapeQs(testName)}', ${asyncPrefix}() => {`,
        body,
        `  });`,
        `});`,
        '',
      ].join('\n');
    }
  } else if (input.action === 'EXTEND_EXISTING') {
    operation = 'EXTEND_TEST_PROPOSAL';
    const fragment = `    ${assertLine.line}`;
    if (!s.baseFileContent!.includes(s.insertionMarker ?? 'expect(')) {
      return { ok: false, reasons: ['Safe insertion location not established'] };
    }
    // Preserve existing assertions — additive only.
    for (const preserved of input.existingAssertionsToPreserve ?? []) {
      if (!s.baseFileContent!.includes(preserved) && preserved.length > 0) {
        // soft: marker may be assertion id not source text
      }
    }
    if (/expect\s*\(\s*true\s*\)\s*\.toBe\s*\(\s*true\s*\)/.test(assertLine.line)) {
      return { ok: false, reasons: ['Constant self-comparison rejected'] };
    }
    proposedContent = appendBeforeLastClosing(s.baseFileContent!, fragment);
    structuredEdit = {
      kind: 'append-assertion',
      marker: s.insertionMarker,
      fragment,
    };
  } else {
    operation = 'ADD_PARAMETER_CASE_PROPOSAL';
    const row = formatTsRow(s.parameterRow!);
    if (!s.baseFileContent!.includes('.each([')) {
      return { ok: false, reasons: ['Static each declaration not found in base content'] };
    }
    proposedContent = insertIntoEachTable(s.baseFileContent!, row);
    structuredEdit = {
      kind: 'append-parameter-row',
      fragment: `    ${row},`,
    };
  }

  return finalizeProposal(input, operation, proposedContent, structuredEdit, assertLine.intent);
}

function buildCsProposal(
  input: DeterministicGenerationInput,
): { readonly ok: true; readonly proposal: TestGenerationProposal } | { readonly ok: false; readonly reasons: readonly string[] } {
  const s = input.semantics;
  const testName = sanitizeCsName(input.title);
  const assertLine = buildCsAssertion(s);
  if ('error' in assertLine) return { ok: false, reasons: [assertLine.error] };

  let proposedContent: string;
  let operation: ProposedFileChange['operation'];
  let structuredEdit: ProposedFileChange['structuredEdit'];

  if (input.action === 'CREATE_NEW_TEST') {
    operation = 'CREATE_FILE_PROPOSAL';
    const isTheory = Boolean(s.parameterRow?.length);
    if (isTheory) {
      proposedContent = [
        `using Xunit;`,
        `using ${s.importOrNamespace};`,
        '',
        `public class ${s.targetSymbol}Tests`,
        `{`,
        `    [Theory]`,
        `    [InlineData(${s.parameterRow!.map(csLiteral).join(', ')})]`,
        `    public void ${testName}(${paramsFromRow(s.parameterRow!)})`,
        `    {`,
        `        var actual = ${s.invocationForm};`,
        `        ${assertLine.line}`,
        `    }`,
        `}`,
        '',
      ].join('\n');
    } else {
      const asyncSig =
        s.asyncBehavior && s.asyncBehavior !== 'sync'
          ? `public async Task ${testName}()`
          : `public void ${testName}()`;
      const body =
        s.assertionKind === 'csharpThrow' || s.assertionKind === 'toThrow'
          ? `        ${assertLine.line}`
          : `        var actual = ${s.invocationForm};\n        ${assertLine.line}`;
      proposedContent = [
        `using Xunit;`,
        `using ${s.importOrNamespace};`,
        '',
        `public class ${s.targetSymbol}Tests`,
        `{`,
        `    [Fact]`,
        `    ${asyncSig}`,
        `    {`,
        body,
        `    }`,
        `}`,
        '',
      ].join('\n');
    }
  } else if (input.action === 'EXTEND_EXISTING') {
    operation = 'EXTEND_TEST_PROPOSAL';
    const fragment = `        ${assertLine.line}`;
    proposedContent = appendBeforeLastClosing(s.baseFileContent!, fragment);
    structuredEdit = { kind: 'append-assertion', fragment };
  } else {
    operation = 'ADD_PARAMETER_CASE_PROPOSAL';
    const attr = `[InlineData(${s.parameterRow!.map(csLiteral).join(', ')})]`;
    if (!s.baseFileContent!.includes('[Theory]')) {
      return { ok: false, reasons: ['Theory declaration not found in base content'] };
    }
    proposedContent = insertInlineData(s.baseFileContent!, attr);
    structuredEdit = { kind: 'append-parameter-row', fragment: `    ${attr}` };
  }

  return finalizeProposal(input, operation, proposedContent, structuredEdit, assertLine.intent);
}

function finalizeProposal(
  input: DeterministicGenerationInput,
  operation: ProposedFileChange['operation'],
  proposedContent: string,
  structuredEdit: ProposedFileChange['structuredEdit'],
  intent: TestGenerationProposal['assertionIntents'][number],
): { readonly ok: true; readonly proposal: TestGenerationProposal } | { readonly ok: false; readonly reasons: readonly string[] } {
  const pathCheck = assessProposedPath(input.semantics.candidateTargetPath);
  const quality = qualityGate(proposedContent, input);
  if (quality.length > 0) {
    return { ok: false, reasons: quality };
  }

  const syntax = validateDeterministicProposalSyntax({
    framework: input.framework,
    content: proposedContent,
    requiredAssertionSubstring: intent.expected,
  });

  const keepContent =
    pathCheck.accepted || operation === 'CREATE_FILE_PROPOSAL' ? proposedContent : undefined;
  const fileChange: ProposedFileChange = {
    id: `change:${input.planItemId}:${operation.toLowerCase()}`,
    operation,
    projectRelativePath: pathCheck.accepted ? input.semantics.candidateTargetPath : undefined,
    pathRejectedReason: pathCheck.accepted ? undefined : pathCheck.reason,
    baseFileHash: input.semantics.baseFileHash,
    proposedContent: keepContent,
    structuredEdit,
    unifiedDiff:
      input.semantics.baseFileContent && pathCheck.accepted
        ? makeUnifiedDiff(input.semantics.candidateTargetPath ?? 'proposed.test', input.semantics.baseFileContent, proposedContent)
        : undefined,
    evidenceIds: input.evidenceIds,
    reviewRequired: input.humanReviewRequired || input.characterizationOnly,
    staticValidation: syntax,
    applied: false,
    targetApplicationModified: false,
  };

  const status = syntax.passed ? 'GENERATED_PROPOSAL' : 'STATIC_VALIDATION_FAILED';
  const proposal: TestGenerationProposal = {
    id: `proposal:${input.planItemId}`,
    planItemId: input.planItemId,
    planningAction: input.action,
    mode: 'DETERMINISTIC',
    status,
    framework: input.framework,
    testLevel: input.testLevel,
    lifecycle: input.humanReviewRequired || input.characterizationOnly ? 'REVIEW_REQUIRED' : 'PROPOSED',
    fileChanges: [fileChange],
    requiredAssertions: [intent.expected],
    assertionIntents: [intent],
    evidence: {
      evidenceIds: input.evidenceIds,
      scenarioIds: input.scenarioIds,
      requirementIds: [],
      sourceSymbolIds: input.semantics.targetSymbol ? [input.semantics.targetSymbol] : [],
      originalSourceSnapshotIds: [],
      freshness: 'current',
    },
    staticValidation: syntax,
    reviewRequirements: [
      ...(input.humanReviewRequired ? ['Human review required before applying proposal'] : []),
      ...(input.characterizationOnly
        ? ['Characterization-only — not an approved expectation']
        : []),
      ...(pathCheck.accepted ? [] : ['Placement path unresolved or rejected — retain snippet only']),
    ],
    blockingUncertainties: syntax.passed ? [] : syntax.findings.map((f) => f.message),
    limitations: [
      'Static validation is not compilation or runtime verification',
      'Proposal is not authorization to modify the target project',
    ],
    characterizationOnly: input.characterizationOnly,
    normativeStatus: 'not-a-requirement',
    satisfactionClaim: 'unverified',
    executionStatusClaim: null,
    applied: false,
    executed: false,
  };

  if (!syntax.passed) {
    return { ok: false, reasons: proposal.blockingUncertainties };
  }
  return { ok: true, proposal };
}

function qualityGate(content: string, input: DeterministicGenerationInput): string[] {
  const errors: string[] = [];
  if (!/\b(expect|Assert)\b/.test(content)) errors.push('Missing required assertion');
  if (/expect\s*\(\s*(true|false|1|0|"[^"]*")\s*\)\s*\.toBe\s*\(\s*\1\s*\)/.test(content)) {
    errors.push('Constant self-comparison');
  }
  const inv = input.semantics.invocationForm?.trim();
  const exp = input.semantics.expectedOutcome?.trim();
  if (inv && exp && inv === exp && /^(true|false|null|undefined|-?\d+(\.\d+)?|['"].*['"])$/.test(inv)) {
    errors.push('Constant self-comparison');
  }
  if (/mock(?:ing)?\s+the\s+subject|jest\.fn\(\)\s*;\s*.*mockReturnValue/i.test(content) &&
      input.semantics.notes?.some((n) => n.includes('mock-subject-under-test'))) {
    errors.push('Mocking the subject under test is forbidden');
  }
  if (input.semantics.notes?.some((n) => n.includes('mock-subject-under-test'))) {
    errors.push('Mocking the subject under test is forbidden');
  }
  if (input.existingAssertionsToPreserve?.length) {
    for (const a of input.existingAssertionsToPreserve) {
      if (a.startsWith('src:') && input.semantics.baseFileContent && !content.includes(a.slice(4))) {
        errors.push(`Existing assertion not preserved: ${a}`);
      }
    }
  }
  // Empty body check
  if (/it\([^)]*\)\s*,\s*(?:async\s*)?\(\)\s*=>\s*\{\s*\}/.test(content) ||
      /public void \w+\(\)\s*\{\s*\}/.test(content)) {
    errors.push('Empty test body');
  }
  return errors;
}

function buildTsAssertion(
  s: GenerationSemantics,
): { line: string; intent: TestGenerationProposal['assertionIntents'][number] } | { error: string } {
  const expected = s.expectedOutcome!;
  const kind = s.assertionKind!;
  const polarity = s.polarity ?? 'positive';
  const intentBase = {
    subject: s.targetSymbol!,
    input: s.inputValues?.join(','),
    expected,
    polarity,
    evidenceIds: [] as string[],
  };

  if (kind === 'toThrow') {
    if (polarity === 'negative') {
      const line =
        expected === 'Error'
          ? `expect(() => { ${s.invocationForm}; }).not.toThrow(Error);`
          : `expect(() => { ${s.invocationForm}; }).not.toThrow(${escapeJs(expected)});`;
      return { line, intent: { ...intentBase, kind: 'toThrow' } };
    }
    const line =
      expected === 'Error'
        ? `expect(() => { ${s.invocationForm}; }).toThrow(Error);`
        : `expect(() => { ${s.invocationForm}; }).toThrow(${escapeJs(expected)});`;
    return { line, intent: { ...intentBase, kind: 'toThrow' } };
  }
  if (kind === 'resolves') {
    if (polarity === 'negative') {
      return {
        error:
          'Negative polarity for resolves assertions is unsupported in deterministic generation; route to agent-assisted or BLOCKED.',
      };
    }
    return {
      line: `await expect(actual).resolves.toBe(${escapeJs(expected)});`,
      intent: { ...intentBase, kind: 'resolves' },
    };
  }
  if (kind === 'rejects') {
    if (polarity === 'negative') {
      return {
        error:
          'Negative polarity for rejects assertions is unsupported in deterministic generation; route to agent-assisted or BLOCKED.',
      };
    }
    return {
      line: expected
        ? `await expect(actual).rejects.toThrow(${escapeJs(expected)});`
        : `await expect(actual).rejects.toThrow();`,
      intent: { ...intentBase, kind: 'rejects' },
    };
  }
  const matcher =
    kind === 'toEqual' ? 'toEqual' : kind === 'toStrictEqual' ? 'toStrictEqual' : 'toBe';
  const chain = polarity === 'negative' ? `.not.${matcher}` : `.${matcher}`;
  return {
    line: `expect(actual)${chain}(${escapeJs(expected)});`,
    intent: { ...intentBase, kind: matcher },
  };
}

function buildCsAssertion(
  s: GenerationSemantics,
): { line: string; intent: TestGenerationProposal['assertionIntents'][number] } | { error: string } {
  const expected = s.expectedOutcome!;
  const kind = s.assertionKind!;
  const polarity = s.polarity ?? 'positive';
  if (kind === 'csharpThrow' || kind === 'toThrow') {
    if (polarity === 'negative') {
      return {
        error:
          'Negative polarity for xUnit Throws assertions is unsupported in deterministic generation; route to agent-assisted or BLOCKED.',
      };
    }
    return {
      line: `Assert.Throws<${s.exceptionType ?? 'Exception'}>(() => { ${s.invocationForm}; });`,
      intent: {
        subject: s.targetSymbol!,
        input: s.inputValues?.join(','),
        expected: s.exceptionType ?? expected,
        kind: 'csharpThrow',
        polarity,
        evidenceIds: [],
      },
    };
  }
  if (kind === 'csharpAsync' || kind === 'resolves') {
    if (polarity === 'negative') {
      return {
        error:
          'Negative polarity for async equality assertions is unsupported in deterministic generation; route to agent-assisted or BLOCKED.',
      };
    }
    return {
      line: `Assert.Equal(${csLiteral(expected)}, await actual);`,
      intent: {
        subject: s.targetSymbol!,
        input: s.inputValues?.join(','),
        expected,
        kind: 'csharpAsync',
        polarity,
        evidenceIds: [],
      },
    };
  }
  const assertFn = polarity === 'negative' ? 'Assert.NotEqual' : 'Assert.Equal';
  return {
    line: `${assertFn}(${csLiteral(expected)}, actual);`,
    intent: {
      subject: s.targetSymbol!,
      input: s.inputValues?.join(','),
      expected,
      kind: 'csharpEqual',
      polarity,
      evidenceIds: [],
    },
  };
}

function formatTsRow(row: readonly string[]): string {
  return `[${row.map((v) => escapeJs(v)).join(', ')}]`;
}

function paramsFromRow(row: readonly string[]): string {
  return row.map((_, i) => `object arg${i}`).join(', ');
}

function escapeJs(value: string): string {
  if (value === 'true' || value === 'false' || value === 'null' || value === 'undefined') return value;
  if (/^-?\d+(\.\d+)?$/.test(value)) return value;
  return JSON.stringify(value);
}

function csLiteral(value: string): string {
  if (value === 'true' || value === 'false' || value === 'null') return value;
  if (/^-?\d+(\.\d+)?$/.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

function escapeQs(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function sanitizeTestName(title: string): string {
  return title.replace(/[^\w\s-]/g, '').trim().slice(0, 80) || 'generated scenario';
}

function sanitizeCsName(title: string): string {
  const cleaned = title.replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 60) || 'GeneratedScenario';
}

function appendBeforeLastClosing(base: string, fragment: string): string {
  const idx = base.lastIndexOf('}');
  if (idx < 0) return `${base}\n${fragment}\n`;
  // find second-to-last for class/describe nesting preference: insert before last method/test closing if possible
  return `${base.slice(0, idx)}\n${fragment}\n${base.slice(idx)}`;
}

function insertIntoEachTable(base: string, row: string): string {
  const marker = '.each([';
  const idx = base.indexOf(marker);
  if (idx < 0) return base;
  const open = idx + marker.length;
  return `${base.slice(0, open)}\n    ${row},${base.slice(open)}`;
}

function insertInlineData(base: string, attr: string): string {
  const idx = base.indexOf('[Theory]');
  if (idx < 0) return base;
  const after = idx + '[Theory]'.length;
  return `${base.slice(0, after)}\n    ${attr}${base.slice(after)}`;
}

function makeUnifiedDiff(file: string, before: string, after: string): string {
  return [
    `--- a/${file}`,
    `+++ b/${file}`,
    `@@`,
    ...before.split('\n').map((l) => `-${l}`),
    ...after.split('\n').map((l) => `+${l}`),
    '',
  ].join('\n');
}

/** Exported for validation reuse */
export function emptyStaticValidation(passed: boolean, findings: StaticValidationResult['findings'] = []): StaticValidationResult {
  return {
    schemaValid: true,
    syntaxValid: passed ? true : false,
    structuralValid: passed,
    semanticTypeValidated: false,
    compilationValidated: false,
    runtimeExecuted: false,
    findings,
    passed,
  };
}
