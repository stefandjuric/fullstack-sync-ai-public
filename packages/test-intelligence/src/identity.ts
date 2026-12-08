import { createHash } from 'node:crypto';
import type { TestFrameworkId } from './types.js';

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function compact(hex: string, length = 16): string {
  return hex.slice(0, length);
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Logical test identity.
 *
 * Prefer framework + project + suite logical key + test name (+ parameterized shape).
 * File path is included when suite key is absent so duplicate names in different
 * files do not collide. Line numbers are never sole keys.
 *
 * Unsupported / ambiguous cases (callers must set discoveryStatus accordingly):
 * - Dynamic test generation without a stable name
 * - Renames without retained logical key
 * - Duplicate names in the same suite without discriminating metadata
 * - Insufficient source evidence
 */
export function testCaseLogicalKey(input: {
  readonly framework: TestFrameworkId | string;
  readonly projectId: string;
  readonly suiteLogicalKey?: string;
  readonly testName: string;
  readonly file?: string;
  readonly parameterizedShapeFingerprint?: string;
}): string {
  const parts = [
    'testcase',
    normalizeToken(input.framework),
    normalizeToken(input.projectId),
    normalizeToken(input.suiteLogicalKey ?? ''),
    normalizeToken(input.testName),
    normalizeToken(input.suiteLogicalKey ? '' : (input.file ?? '')),
    normalizeToken(input.parameterizedShapeFingerprint ?? ''),
  ];
  return parts.join('\0');
}

export function testCaseLogicalId(input: Parameters<typeof testCaseLogicalKey>[0]): string {
  return `tc:${compact(sha256Hex(testCaseLogicalKey(input)))}`;
}

export function testSuiteLogicalId(input: {
  readonly framework: TestFrameworkId | string;
  readonly projectId: string;
  readonly suiteName: string;
  readonly file?: string;
}): string {
  const key = [
    'suite',
    normalizeToken(input.framework),
    normalizeToken(input.projectId),
    normalizeToken(input.suiteName),
    normalizeToken(input.file ?? ''),
  ].join('\0');
  return `tsuite:${compact(sha256Hex(key))}`;
}

export function testAssertionLogicalId(input: {
  readonly testCaseId: string;
  readonly category: string;
  readonly target?: string;
  readonly expectedFingerprint?: string;
  readonly ordinal?: number;
}): string {
  const key = [
    'assertion',
    input.testCaseId,
    normalizeToken(input.category),
    normalizeToken(input.target ?? ''),
    normalizeToken(input.expectedFingerprint ?? ''),
    String(input.ordinal ?? 0),
  ].join('\0');
  return `tassert:${compact(sha256Hex(key))}`;
}

export function testSubjectLogicalId(input: {
  readonly kind: string;
  readonly canonicalId: string;
}): string {
  const key = ['tsubject', normalizeToken(input.kind), input.canonicalId].join('\0');
  return `tsubj:${compact(sha256Hex(key))}`;
}

/**
 * Stable association identity.
 *
 * Prefer relationshipType (+ optional assertionId / requirementRevision) when present
 * so formatting-only and reordering changes do not churn ids. Legacy callers that
 * pass only classification keep the F10.1 fingerprint.
 */
export function testAssociationLogicalId(input: {
  readonly testCaseId: string;
  readonly subjectRefId: string;
  readonly classification: string;
  readonly relationshipType?: string;
  readonly assertionId?: string;
  readonly requirementRevision?: number;
}): string {
  if (input.relationshipType) {
    const key = [
      'tassoc',
      input.testCaseId,
      input.subjectRefId,
      normalizeToken(input.relationshipType),
      normalizeToken(input.assertionId ?? ''),
      input.requirementRevision === undefined ? '' : String(input.requirementRevision),
    ].join('\0');
    return `tassoc:${compact(sha256Hex(key))}`;
  }
  const key = ['tassoc', input.testCaseId, input.subjectRefId, input.classification].join('\0');
  return `tassoc:${compact(sha256Hex(key))}`;
}

export function testScenarioLogicalId(input: {
  readonly origin: string;
  readonly title: string;
  readonly relatedRequirementIds?: readonly string[];
  readonly relatedBusinessRuleIds?: readonly string[];
}): string {
  const key = [
    'tscenario',
    normalizeToken(input.origin),
    normalizeToken(input.title),
    ...(input.relatedRequirementIds ?? []).map(normalizeToken).sort(),
    ...(input.relatedBusinessRuleIds ?? []).map(normalizeToken).sort(),
  ].join('\0');
  return `tscene:${compact(sha256Hex(key))}`;
}

export function testEvidenceLinkLogicalId(input: {
  readonly evidenceId: string;
  readonly role: string;
}): string {
  const key = ['tevl', input.evidenceId, input.role].join('\0');
  return `tevl:${compact(sha256Hex(key))}`;
}

export function testExecutionLogicalId(input: {
  readonly testRunId: string;
  readonly testCaseId: string;
}): string {
  const key = ['texec', input.testRunId, input.testCaseId].join('\0');
  return `texec:${compact(sha256Hex(key))}`;
}

/**
 * Thin docs-layer TestReference identity (F9). Prefer testCaseLogicalId for F10 inventory.
 * Kept for bridging without inventing a second docs identity scheme.
 */
export function docsCompatibleTestId(input: {
  readonly framework: string;
  readonly file: string;
  readonly symbolName: string;
}): string {
  const key = ['test', input.framework, input.file, input.symbolName].join('\0');
  return `test:${compact(sha256Hex(key))}`;
}
