import type { TestFrameworkId } from './types.js';
import type { FrameworkGenerationCapability } from './generation-types.js';

/**
 * F10.7 framework generation capability matrix.
 * Discovery support ≠ deterministic generation support.
 * Adapters remain internal modules within @fssync/test-intelligence (no separate package).
 */
export const F10_7_FRAMEWORK_GENERATION_CAPABILITIES: readonly FrameworkGenerationCapability[] = [
  {
    frameworkId: 'vitest',
    discovered: true,
    staticallyUnderstood: true,
    deterministicGeneration: 'supported',
    agentAssistedGeneration: 'supported',
    existingTestExtension: 'partial',
    parameterizedCaseExtension: 'partial',
    staticSyntaxValidation: 'supported',
    semanticCompilationVerification: 'unavailable',
    runtimeExecution: 'not-performed',
    supportedDeterministicPatterns: [
      'pure-function-invocation',
      'literal-boolean',
      'literal-string',
      'literal-number',
      'null-undefined',
      'toBe',
      'toEqual',
      'toStrictEqual',
      'toThrow-sync',
      'resolves',
      'rejects',
      'static-test-each-row',
      'additive-assertion-extension',
    ],
    notes: [
      'Primary deterministic TypeScript adapter.',
      'Dynamic each tables unsupported for deterministic parameter extension.',
    ],
  },
  {
    frameworkId: 'jest',
    discovered: true,
    staticallyUnderstood: true,
    deterministicGeneration: 'partial',
    agentAssistedGeneration: 'supported',
    existingTestExtension: 'partial',
    parameterizedCaseExtension: 'partial',
    staticSyntaxValidation: 'supported',
    semanticCompilationVerification: 'unavailable',
    runtimeExecution: 'not-performed',
    supportedDeterministicPatterns: [
      'pure-function-invocation',
      'literal-boolean',
      'literal-string',
      'literal-number',
      'toBe',
      'toEqual',
      'toThrow-sync',
      'resolves',
      'rejects',
      'static-test-each-row',
    ],
    notes: [
      'Reuses Vitest-compatible assertion patterns when framework identity is jest.',
      'RTL-heavy patterns route to agent-assisted.',
    ],
  },
  {
    frameworkId: 'react-testing-library',
    discovered: true,
    staticallyUnderstood: true,
    deterministicGeneration: 'unsupported',
    agentAssistedGeneration: 'partial',
    existingTestExtension: 'unsupported',
    parameterizedCaseExtension: 'unsupported',
    staticSyntaxValidation: 'partial',
    semanticCompilationVerification: 'unavailable',
    runtimeExecution: 'not-performed',
    supportedDeterministicPatterns: [],
    notes: [
      'Project-specific render helpers usually required — agent-assisted only.',
      'Does not replace backend authorization or persistence verification.',
    ],
  },
  {
    frameworkId: 'xunit',
    discovered: true,
    staticallyUnderstood: true,
    deterministicGeneration: 'supported',
    agentAssistedGeneration: 'supported',
    existingTestExtension: 'partial',
    parameterizedCaseExtension: 'partial',
    staticSyntaxValidation: 'supported',
    semanticCompilationVerification: 'unavailable',
    runtimeExecution: 'not-performed',
    supportedDeterministicPatterns: [
      'pure-method-invocation',
      'literal-boolean',
      'literal-string',
      'literal-number',
      'null-expectation',
      'assert-equal',
      'assert-throws',
      'async-await-assert',
      'inline-data-row',
      'additive-assertion-extension',
    ],
    notes: [
      'Primary deterministic C# adapter.',
      'No fabricated DI/constructor/service registration.',
      'HTTP/middleware/DB integration routes to agent-assisted or blocked.',
    ],
  },
  {
    frameworkId: 'nunit',
    discovered: true,
    staticallyUnderstood: true,
    deterministicGeneration: 'unsupported',
    agentAssistedGeneration: 'partial',
    existingTestExtension: 'unsupported',
    parameterizedCaseExtension: 'unsupported',
    staticSyntaxValidation: 'partial',
    semanticCompilationVerification: 'unavailable',
    runtimeExecution: 'not-performed',
    supportedDeterministicPatterns: [],
    notes: ['Initial F10.7 support is agent-assisted only.'],
  },
  {
    frameworkId: 'mstest',
    discovered: true,
    staticallyUnderstood: true,
    deterministicGeneration: 'unsupported',
    agentAssistedGeneration: 'partial',
    existingTestExtension: 'unsupported',
    parameterizedCaseExtension: 'unsupported',
    staticSyntaxValidation: 'partial',
    semanticCompilationVerification: 'unavailable',
    runtimeExecution: 'not-performed',
    supportedDeterministicPatterns: [],
    notes: ['Initial F10.7 support is agent-assisted only.'],
  },
];

export function getFrameworkGenerationCapability(
  frameworkId: string | undefined,
): FrameworkGenerationCapability | undefined {
  if (!frameworkId) return undefined;
  return F10_7_FRAMEWORK_GENERATION_CAPABILITIES.find((c) => c.frameworkId === frameworkId);
}

export function resolveGenerationFrameworkId(
  framework: string | undefined,
): TestFrameworkId | undefined {
  if (!framework) return undefined;
  const known = F10_7_FRAMEWORK_GENERATION_CAPABILITIES.map((c) => c.frameworkId);
  return known.includes(framework as TestFrameworkId)
    ? (framework as TestFrameworkId)
    : undefined;
}
