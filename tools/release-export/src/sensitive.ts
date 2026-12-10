import type { FindingSeverity, ValidationFinding } from './types.ts';

/**
 * Bounded heuristic sensitive-content scan.
 * Never returns matched secret values — only safe metadata.
 * Heuristics cannot prove absence of all secrets.
 *
 * F15.2.2: synthetic test fixtures and detector-definition self-references still
 * emit findings for audit, but do not block publication by themselves. Real
 * credentials outside those classes still set blocksPublication=true.
 */

const PEM_BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
// Require a token-like first character after "bearer " so prose such as
// "redaction / bearer / PEM" does not false-positive as an Authorization value.
const BEARER = /bearer\s+[a-z0-9][a-z0-9._~+/-]*=*/i;
const PROVIDER_TOKEN =
  /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,}|sk-[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9_]+|sk_test_[A-Za-z0-9_]+|fssync_syn_secret_[A-Za-z0-9_]+)\b/;
const JWT_TOKEN = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/;
const CREDENTIAL_URL =
  /\b(https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/([^/\s:@"'`]+):([^/\s@"'`]+)@/i;
const HARDCODED_SECRET_ASSIGNMENT =
  /\b(?:api[_-]?key|api[_-]?secret|client[_-]?secret|private[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|secret[_-]?key|password|passwd|db[_-]?password)\b\s*[:=]\s*(['"`])([^'"`\r\n]{8,})\1/i;
const ABSOLUTE_DEVELOPER_PATH =
  /(?:\/(?:home|Users)\/[A-Za-z0-9._-]+\/[^\s"'<>\\]+|\b[A-Za-z]:\\Users\\[^\s"'<>]+)/;
const PRIVATE_PROJECT = /\b(zrnce|rivio|synprivx|synprivy)\b/i;
const AUTHORIZATION_HEADER = /authorization\s*[:=]\s*['"]?\s*bearer\s+[^\s'"]+/i;
const SYNTHETIC_HOME_PATH =
  /\/home\/(?:alice|developer|testuser)\b|C:\\Users\\(?:alice|developer|secret)\b/i;

const ENV_BASENAME = /(?:^|\/)\.env(?:\.|$)/i;

const DETECTOR_DEFINITION_PATHS = new Set([
  'tools/release-export/src/sensitive.ts',
  'tools/release-export/src/classify.ts',
  'tools/release-export/src/validate.ts',
  'tools/release-export/policy.v1.json',
  'tools/release-export/frozen-verification-manifest.json',
  'tools/release-export/sanitization-classification-report.md',
  'tools/release-export/release-export.test.ts',
  'scripts/pack-preview.mjs',
  'docs/iterations/f13-2b-sanitization-findings.md',
]);

export interface SensitiveScanInput {
  readonly relativePath: string;
  readonly text: string | null;
  readonly isBinary: boolean;
}

function isTestOrSpecPath(rel: string): boolean {
  return /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);
}

function isSyntheticFixturePath(rel: string): boolean {
  const n = rel.replaceAll('\\', '/');
  return (
    n.includes('/fixtures/') ||
    n.startsWith('fixtures/') ||
    n.includes('fixtures/test-execution-isolation/')
  );
}

function isDetectorDefinitionPath(rel: string): boolean {
  return DETECTOR_DEFINITION_PATHS.has(rel.replaceAll('\\', '/'));
}

function isSyntheticSecretContext(rel: string): boolean {
  return isTestOrSpecPath(rel) || isSyntheticFixturePath(rel) || isDetectorDefinitionPath(rel);
}

export function scanSensitiveContent(input: SensitiveScanInput): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  const rel = input.relativePath.replaceAll('\\', '/');
  const testPath = isTestOrSpecPath(rel);
  const detectorPath = isDetectorDefinitionPath(rel);
  const syntheticSecret = isSyntheticSecretContext(rel);

  if (ENV_BASENAME.test(rel) && !rel.endsWith('.env.example')) {
    // Isolation sentinels under fixtures/ are synthetic and reviewed.
    const syntheticEnv = rel.includes('fixtures/test-execution-isolation/');
    findings.push(
      finding(
        'ENVIRONMENT_CREDENTIALS',
        syntheticEnv ? 'medium' : 'critical',
        rel,
        'filename',
        syntheticEnv
          ? 'Reviewed synthetic isolation sentinel — keep out of runtime packages.'
          : 'Exclude environment files containing values; keep only reviewed .env.example templates.',
        !syntheticEnv,
        syntheticEnv
          ? 'Synthetic isolation .env sentinel (non-blocking)'
          : 'Environment file basename matched',
      ),
    );
  }

  if (input.isBinary || input.text === null) {
    return findings;
  }

  const lines = input.text.split(/\r?\n/);
  // Cap scan size for bounded validation
  const maxLines = Math.min(lines.length, 20_000);
  for (let i = 0; i < maxLines; i += 1) {
    const line = lines[i]!;
    const location = `line ${i + 1}`;

    if (PEM_BEGIN.test(line)) {
      findings.push(
        finding(
          'HEURISTIC_SECRET_INDICATOR',
          syntheticSecret ? 'medium' : 'critical',
          rel,
          location,
          syntheticSecret
            ? 'Synthetic PEM fixture/test/docs — keep production detection enabled.'
            : 'Remove private key material before any public export.',
          !syntheticSecret,
          syntheticSecret
            ? 'PEM private-key marker (synthetic fixture/test/docs)'
            : 'PEM private-key marker',
        ),
      );
    }
    if (PROVIDER_TOKEN.test(line) || JWT_TOKEN.test(line) || BEARER.test(line) || AUTHORIZATION_HEADER.test(line)) {
      findings.push(
        finding(
          'HEURISTIC_SECRET_INDICATOR',
          syntheticSecret ? 'medium' : 'critical',
          rel,
          location,
          syntheticSecret
            ? 'Synthetic token fixture/test/docs — heuristics ≠ proof of live credentials.'
            : 'Rotate any exposed credential offline; remove from export candidate.',
          !syntheticSecret,
          syntheticSecret
            ? 'Token/authorization heuristic match (synthetic fixture/test/docs)'
            : 'Token/authorization heuristic match',
        ),
      );
    }
    if (CREDENTIAL_URL.test(line) || HARDCODED_SECRET_ASSIGNMENT.test(line)) {
      findings.push(
        finding(
          'HEURISTIC_SECRET_INDICATOR',
          syntheticSecret ? 'medium' : 'critical',
          rel,
          location,
          syntheticSecret
            ? 'Synthetic credential assignment in fixture/test/docs — keep production detection enabled.'
            : 'Remove embedded credentials or connection strings.',
          !syntheticSecret,
          syntheticSecret
            ? 'Credential assignment/URL heuristic match (synthetic fixture/test/docs)'
            : 'Credential assignment/URL heuristic match',
        ),
      );
    }
    if (ABSOLUTE_DEVELOPER_PATH.test(line)) {
      const syntheticAbs = SYNTHETIC_HOME_PATH.test(line) || testPath || detectorPath;
      findings.push(
        finding(
          'ABSOLUTE_DEVELOPER_PATH',
          'medium',
          rel,
          location,
          syntheticAbs
            ? 'Synthetic absolute path in test/docs — prefer portable paths in public reports.'
            : 'Replace developer-specific absolute paths with repo-relative references (F12).',
          !syntheticAbs,
          syntheticAbs
            ? 'Absolute home/Users path heuristic match (synthetic/portable-safe)'
            : 'Absolute home/Users path heuristic match',
        ),
      );
    }
    if (PRIVATE_PROJECT.test(line)) {
      findings.push(
        finding(
          'PRIVATE_PROJECT_MATERIAL',
          detectorPath ? 'info' : 'high',
          rel,
          location,
          detectorPath
            ? 'Detector/policy self-reference — required for fail-closed export.'
            : 'Rewrite or exclude private project references before publication (F12).',
          !detectorPath,
          detectorPath
            ? 'Private project name marker (detector definition)'
            : 'Private project name marker',
        ),
      );
    }
  }

  return dedupeFindings(findings);
}

function finding(
  category: ValidationFinding['category'],
  severity: FindingSeverity,
  relativePath: string,
  location: string,
  requiredReviewAction: string,
  blocksPublication: boolean,
  safeDetail: string,
): ValidationFinding {
  return {
    category,
    severity,
    relativePath,
    location,
    requiredReviewAction,
    blocksPublication,
    safeDetail,
  };
}

function dedupeFindings(findings: ValidationFinding[]): ValidationFinding[] {
  const seen = new Set<string>();
  const out: ValidationFinding[] = [];
  for (const f of findings) {
    const key = `${f.category}|${f.relativePath}|${f.location}|${f.safeDetail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}
