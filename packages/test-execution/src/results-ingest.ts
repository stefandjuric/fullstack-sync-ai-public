import type { ExecutionFrameworkId, RuntimeTestResult, StructuredRunnerReport, TestOutcome } from './types.js';

export function ingestVitestJson(raw: string): StructuredRunnerReport {
  try {
    const parsed = JSON.parse(raw) as {
      testResults?: Array<{
        name?: string;
        status?: string;
        assertionResults?: Array<{
          fullName?: string;
          title?: string;
          status?: string;
          duration?: number;
          failureMessages?: string[];
        }>;
      }>;
      numPassedTests?: number;
      numFailedTests?: number;
      numPendingTests?: number;
      numTotalTests?: number;
    };
    if (!parsed || typeof parsed !== 'object') {
      return malformed('vitest', 'vitest-json');
    }

    const tests: RuntimeTestResult[] = [];
    for (const file of parsed.testResults ?? []) {
      for (const assertion of file.assertionResults ?? []) {
        const runtimeName = assertion.fullName ?? assertion.title ?? 'unknown';
        tests.push({
          runtimeName,
          mappingStatus: 'unresolved',
          outcome: mapVitestStatus(assertion.status),
          durationMs: assertion.duration,
          failureMessage: assertion.failureMessages?.[0],
        });
      }
    }

    const passed = tests.filter((t) => t.outcome === 'PASSED').length;
    const failed = tests.filter((t) => t.outcome === 'FAILED').length;
    const skipped = tests.filter((t) => t.outcome === 'SKIPPED').length;

    return {
      framework: 'vitest',
      format: 'vitest-json',
      parseStatus: 'ok',
      tests,
      passed: parsed.numPassedTests ?? passed,
      failed: parsed.numFailedTests ?? failed,
      skipped: parsed.numPendingTests ?? skipped,
      totalReported: parsed.numTotalTests ?? tests.length,
    };
  } catch {
    return malformed('vitest', 'vitest-json');
  }
}

function mapVitestStatus(status: string | undefined): TestOutcome {
  switch (status) {
    case 'passed':
      return 'PASSED';
    case 'failed':
      return 'FAILED';
    case 'pending':
    case 'skipped':
    case 'todo':
      return 'SKIPPED';
    default:
      return 'UNKNOWN';
  }
}

export function ingestTrx(raw: string): StructuredRunnerReport {
  if (!raw.includes('TestRun') || !raw.includes('UnitTestResult')) {
    // Still try counters-only
    if (!raw.includes('TestRun')) {
      return malformed('xunit', 'trx');
    }
  }
  try {
    const tests: RuntimeTestResult[] = [];
    const resultRegex =
      /<UnitTestResult\b[^>]*\btestName="([^"]+)"[^>]*\boutcome="([^"]+)"[^>]*(?:\bduration="([^"]+)")?[^>]*\/?>/g;
    let match: RegExpExecArray | null;
    while ((match = resultRegex.exec(raw)) !== null) {
      const runtimeName = match[1] ?? 'unknown';
      const outcomeRaw = match[2] ?? 'Unknown';
      tests.push({
        runtimeName,
        mappingStatus: 'unresolved',
        outcome: mapTrxOutcome(outcomeRaw),
        durationMs: parseTrxDuration(match[3]),
      });
    }

    const countersMatch = raw.match(
      /<Counters\b[^>]*\btotal="(\d+)"[^>]*\bexecuted="(\d+)"[^>]*\bpassed="(\d+)"[^>]*\bfailed="(\d+)"/,
    );

    if (tests.length === 0 && !countersMatch) {
      return {
        framework: 'xunit',
        format: 'malformed',
        parseStatus: 'malformed',
        tests: [],
        passed: 0,
        failed: 0,
        skipped: 0,
        totalReported: 0,
      };
    }

    const passed = countersMatch ? Number(countersMatch[3]) : tests.filter((t) => t.outcome === 'PASSED').length;
    const failed = countersMatch ? Number(countersMatch[4]) : tests.filter((t) => t.outcome === 'FAILED').length;
    const skipped = tests.filter((t) => t.outcome === 'SKIPPED').length;
    const totalReported = countersMatch ? Number(countersMatch[1]) : tests.length;

    return {
      framework: 'xunit',
      format: 'trx',
      parseStatus: tests.length === 0 ? 'partial' : 'ok',
      tests,
      passed,
      failed,
      skipped,
      totalReported,
    };
  } catch {
    return malformed('xunit', 'trx');
  }
}

function mapTrxOutcome(outcome: string): TestOutcome {
  switch (outcome) {
    case 'Passed':
      return 'PASSED';
    case 'Failed':
      return 'FAILED';
    case 'NotExecuted':
    case 'Skipped':
      return 'SKIPPED';
    case 'Timeout':
    case 'Error':
      return 'ERROR';
    default:
      return 'UNKNOWN';
  }
}

function parseTrxDuration(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parts = value.split(':');
  if (parts.length !== 3) return undefined;
  const [hh, mm, ss] = parts;
  const seconds = Number(hh) * 3600 + Number(mm) * 60 + Number(ss);
  if (!Number.isFinite(seconds)) return undefined;
  return Math.round(seconds * 1000);
}

function malformed(
  framework: ExecutionFrameworkId,
  format: StructuredRunnerReport['format'],
): StructuredRunnerReport {
  return {
    framework,
    format: format === 'vitest-json' || format === 'trx' ? format : 'malformed',
    parseStatus: 'malformed',
    tests: [],
    passed: 0,
    failed: 0,
    skipped: 0,
    totalReported: 0,
  };
}

/**
 * Map runtime names to static ids only when uniquely evidenced.
 * Preserve ambiguous/unresolved mappings — never fabricate static ids.
 */
export function mapRuntimeToStaticIds(
  tests: readonly RuntimeTestResult[],
  staticIndex: Readonly<Record<string, string>>,
): RuntimeTestResult[] {
  return tests.map((t) => {
    const direct = staticIndex[t.runtimeName];
    if (direct) {
      return { ...t, staticTestCaseId: direct, mappingStatus: 'mapped' as const };
    }
    const matches = Object.entries(staticIndex).filter(
      ([runtime]) => runtime.endsWith(t.runtimeName) || t.runtimeName.endsWith(runtime),
    );
    if (matches.length === 1) {
      return { ...t, staticTestCaseId: matches[0]![1], mappingStatus: 'mapped' as const };
    }
    if (matches.length > 1) {
      return { ...t, mappingStatus: 'ambiguous' as const };
    }
    return { ...t, mappingStatus: 'unresolved' as const };
  });
}
