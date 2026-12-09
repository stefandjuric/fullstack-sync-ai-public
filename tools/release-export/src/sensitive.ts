import type { FindingSeverity, ValidationFinding } from './types.ts';

/**
 * Bounded heuristic sensitive-content scan.
 * Never returns matched secret values — only safe metadata.
 * Heuristics cannot prove absence of all secrets.
 */

const PEM_BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const BEARER = /bearer\s+[a-z0-9._~+/-]+=*/i;
const PROVIDER_TOKEN =
  /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,}|sk-[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9_]+|sk_test_[A-Za-z0-9_]+|fssync_syn_secret_[A-Za-z0-9_]+)\b/;
const JWT_TOKEN = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/;
const CREDENTIAL_URL =
  /\b(https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/([^/\s:@"'`]+):([^/\s@"'`]+)@/i;
const HARDCODED_SECRET_ASSIGNMENT =
  /\b(?:api[_-]?key|api[_-]?secret|client[_-]?secret|private[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|secret[_-]?key|password|passwd|db[_-]?password)\b\s*[:=]\s*(['"`])([^'"`\r\n]{8,})\1/i;
const ABSOLUTE_DEVELOPER_PATH =
  /(?:\/(?:home|Users)\/[A-Za-z0-9._-]+\/[^\s"'<>\\]+|\b[A-Za-z]:\\Users\\[^\s"'<>]+)/;
const PRIVATE_PROJECT = /\b(synprivx|synprivy|synprivx|synprivy)\b/i;
const AUTHORIZATION_HEADER = /authorization\s*[:=]\s*['"]?\s*bearer\s+[^\s'"]+/i;

const ENV_BASENAME = /(?:^|\/)\.env(?:\.|$)/i;

export interface SensitiveScanInput {
  readonly relativePath: string;
  readonly text: string | null;
  readonly isBinary: boolean;
}

export function scanSensitiveContent(input: SensitiveScanInput): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  const rel = input.relativePath.replaceAll('\\', '/');

  if (ENV_BASENAME.test(rel) && !rel.endsWith('.env.example')) {
    findings.push(
      finding(
        'ENVIRONMENT_CREDENTIALS',
        'critical',
        rel,
        'filename',
        'Exclude environment files containing values; keep only reviewed .env.example templates.',
        true,
        'Environment file basename matched',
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
          'critical',
          rel,
          location,
          'Remove private key material before any public export.',
          true,
          'PEM private-key marker',
        ),
      );
    }
    if (PROVIDER_TOKEN.test(line) || JWT_TOKEN.test(line) || BEARER.test(line) || AUTHORIZATION_HEADER.test(line)) {
      findings.push(
        finding(
          'HEURISTIC_SECRET_INDICATOR',
          'critical',
          rel,
          location,
          'Rotate any exposed credential offline; remove from export candidate.',
          true,
          'Token/authorization heuristic match',
        ),
      );
    }
    if (CREDENTIAL_URL.test(line) || HARDCODED_SECRET_ASSIGNMENT.test(line)) {
      findings.push(
        finding(
          'HEURISTIC_SECRET_INDICATOR',
          'critical',
          rel,
          location,
          'Remove embedded credentials or connection strings.',
          true,
          'Credential assignment/URL heuristic match',
        ),
      );
    }
    if (ABSOLUTE_DEVELOPER_PATH.test(line)) {
      findings.push(
        finding(
          'ABSOLUTE_DEVELOPER_PATH',
          'medium',
          rel,
          location,
          'Replace developer-specific absolute paths with repo-relative references (F12).',
          true,
          'Absolute home/Users path heuristic match',
        ),
      );
    }
    if (PRIVATE_PROJECT.test(line)) {
      // Path already excluded for synprivx filenames; body mentions still need review when file is included
      findings.push(
        finding(
          'PRIVATE_PROJECT_MATERIAL',
          'high',
          rel,
          location,
          'Rewrite or exclude private project references before publication (F12).',
          true,
          'Private project name marker',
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
