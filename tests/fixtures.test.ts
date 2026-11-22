import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOpenApi } from '@fssync/openapi';
import { loadConfig, scanProject, type ScanReport } from '@fssync/core';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const validRoot = path.join(repoRoot, 'fixtures/valid-project');
const brokenRoot = path.join(repoRoot, 'fixtures/broken-project');

function scan(projectRoot: string): ScanReport {
  return scanProject({
    projectRoot,
    config: loadConfig(path.join(projectRoot, 'fssync.config.json')),
  });
}

function location(file: string, needle: string): { line: number; column: number } {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const column = lines[index]?.indexOf(needle) ?? -1;
    if (column >= 0) return { line: index + 1, column: column + 1 };
  }
  throw new Error(`Unable to find ${needle} in ${file}`);
}

function fingerprint(directory: string): string {
  const hash = createHash('sha256');
  const files: string[] = [];
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  walk(directory);
  for (const file of files.sort()) {
    hash.update(path.relative(directory, file));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex');
}

describe('fixture projects', () => {
  it('resolves the fixture OpenAPI references used by the comparison', () => {
    const contract = parseOpenApi(fs.readFileSync(path.join(validRoot, 'openapi.json'), 'utf8'));
    const post = contract.operations.find((operation) => operation.method === 'POST');
    expect(post?.parameters.find((parameter) => parameter.name === 'slug')?.schema.kind).toBe(
      'string',
    );
    expect(post?.requestBody?.schema?.required).toEqual(['slug', 'status']);
    expect(post?.requestBody?.schema?.properties?.status?.enum).toEqual(['draft', 'published']);
    expect(contract.schemas.Content?.properties?.title?.nullable).toBe(true);
  });

  it('does not produce findings for the valid fixture and ignores tests, dist, generated, and node_modules', () => {
    const before = fingerprint(validRoot);
    const report = scan(validRoot);
    expect(fingerprint(validRoot)).toBe(before);
    expect(report.summary.errors).toBe(0);
    expect(report.summary.warnings).toBe(0);
    expect(report.findings).toEqual([]);
    expect(report.summary.totalCalls).toBe(6);
    expect(report.summary.matchedCalls).toBe(6);
    expect(report.summary.unresolvedCalls).toBe(0);
    expect(
      report.filesScanned.some(
        (file) =>
          file.includes('node_modules') ||
          file.includes('/dist/') ||
          file.includes('/generated/') ||
          file.endsWith('.test.ts'),
      ),
    ).toBe(false);
    expect(report.calls.filter((call) => call.responseCompared).length).toBeGreaterThan(0);
    expect(report.calls.every((call) => call.matched)).toBe(true);
  });

  it('reports the broken fixture rules at the calling line and column', () => {
    const before = fingerprint(brokenRoot);
    const report = scan(brokenRoot);
    expect(fingerprint(brokenRoot)).toBe(before);
    expect(fs.existsSync(path.join(brokenRoot, 'apps/web/src/scanner-executed.txt'))).toBe(false);
    expect(fs.existsSync(path.join(brokenRoot, 'apps/web/src/scanner-executed-shell.txt'))).toBe(
      false,
    );
    expect(fs.existsSync(path.join(brokenRoot, 'ran.txt'))).toBe(false);

    const expectAt = (ruleId: string, relativeFile: string, needle: string) => {
      const expected = location(path.join(brokenRoot, relativeFile), needle);
      const finding = report.findings.find(
        (item) => item.ruleId === ruleId && item.file === relativeFile.replaceAll('\\', '/'),
      );
      expect(finding, ruleId).toMatchObject({ line: expected.line, column: expected.column });
    };

    expectAt('ENDPOINT_NOT_FOUND', 'apps/web/src/missing-endpoint.ts', 'axios.get');
    expectAt('HTTP_METHOD_MISMATCH', 'apps/web/src/wrong-method.ts', 'axios.delete');
    expectAt('MISSING_REQUIRED_REQUEST_FIELD', 'apps/web/src/missing-field.ts', 'axios.post');
    expectAt('INVALID_ENUM_VALUE', 'apps/web/src/invalid-enum.ts', 'axios.post');
    expectAt('UNKNOWN_REQUEST_FIELD', 'apps/web/src/unknown-field.ts', 'axios.post');
    expectAt('RESPONSE_TYPE_MISMATCH', 'apps/web/src/response-mismatch.ts', 'axios.get');
    expectAt('UNRESOLVED_CALL', 'apps/web/src/unresolved-call.ts', 'fetch(');
    expectAt('INVALID_ENUM_VALUE', 'apps/web/src/invalid-query.ts', 'fetch(');

    const missing = report.findings.filter(
      (finding) => finding.file === 'apps/web/src/missing-field.ts',
    );
    expect(missing.map((finding) => finding.description).join(' ')).toContain('slug');
    expect(missing.map((finding) => finding.description).join(' ')).toContain('status');
    expect(
      report.findings.find((finding) => finding.file === 'apps/web/src/response-mismatch.ts')
        ?.observed,
    ).toContain('number');
    expect(
      report.findings.some(
        (finding) =>
          finding.file === 'apps/web/src/do-not-execute.ts' && finding.severity === 'error',
      ),
    ).toBe(false);
  });
});
