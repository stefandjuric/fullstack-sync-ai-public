import { createHash } from 'node:crypto';

const BEARER = /bearer\s+[a-z0-9._~+/-]+=*/gi;
const SECRET_TOKEN = /\b(?:(?:sk|pk)_(?:live|test)_[A-Za-z0-9]+|fssync_syn_secret_[A-Za-z0-9]+)\b/g;

const ABSOLUTE_PATH =
  /(?:\/(?:home|Users|tmp|var|opt|private|root)\/[^\s"'<>\\]+|\b[A-Za-z]:[\\/][^\s"'<>]+)/g;

const SENSITIVE_BASENAMES = new Set([
  '.env',
  '.npmrc',
  '.netrc',
  'id_rsa',
  'id_ed25519',
  'credentials.json',
  'secrets.json',
]);

const SENSITIVE_SUFFIXES = ['.pem', '.key', '.p12', '.pfx'];

const PEM_BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const PEM_END = /-----END [A-Z0-9 ]*PRIVATE KEY-----/;
const JWT_TOKEN = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const PROVIDER_TOKEN =
  /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,}|sk-[A-Za-z0-9_-]{20,})\b/g;
const CREDENTIAL_URL =
  /\b(https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/([^/\s:@"'`]+):([^/\s@"'`]+)@/gi;
const HARDCODED_SECRET_ASSIGNMENT =
  /(\b(?:api[_-]?key|api[_-]?secret|client[_-]?secret|private[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|secret[_-]?key|password|passwd|db[_-]?password)\b\s*[:=]\s*)(['"`])([^'"`\r\n]{8,})\2/gi;

export function redactText(value: string): string {
  return value.replace(BEARER, 'Bearer [redacted]').replace(SECRET_TOKEN, '[redacted]');
}

export function redactList(values: string[]): string[] {
  return values.map((value) => redactText(value));
}

/** Redacts secrets and absolute machine paths in source/context text. */
export function redactSourceText(value: string): string {
  return redactText(value).replace(ABSOLUTE_PATH, '[redacted-path]');
}

/**
 * Redacts absolute machine paths and sensitive filenames (e.g. `.env`, `*.pem`, `credentials.json`)
 * while keeping normal project-relative paths intact.
 */
export function redactSourcePath(filePath: string): string {
  const normalized = filePath.replaceAll('\\', '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1).toLowerCase();
  const isAbsolute = normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized);
  const isSensitiveBase =
    SENSITIVE_BASENAMES.has(base) ||
    (base.startsWith('.env.') && base !== '.env.example') ||
    SENSITIVE_SUFFIXES.some((suffix) => base.endsWith(suffix)) ||
    base.includes('secret') ||
    base.includes('credential');
  if (isAbsolute || isSensitiveBase) {
    const hash = createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 8);
    return `[redacted-file:${hash}]`;
  }
  return redactSourceText(normalized);
}

/**
 * Redacts recognizable credentials, tokens, private keys, and absolute paths from source lines
 * while strictly preserving 1:1 line count and line mapping.
 *
 * Heuristic redaction reduces accidental secret exposure but cannot guarantee detection of every secret.
 */
export function redactSourceLines(lines: readonly string[]): {
  lines: string[];
  redactedCount: number;
  redactedMask: boolean[];
} {
  const output: string[] = [];
  const redactedMask: boolean[] = [];
  let redactedCount = 0;
  let inPemBlock = false;

  for (const original of lines) {
    if (inPemBlock) {
      output.push('[redacted-private-key]');
      redactedMask.push(true);
      redactedCount += 1;
      if (PEM_END.test(original)) inPemBlock = false;
      continue;
    }

    if (PEM_BEGIN.test(original)) {
      output.push('[redacted-private-key]');
      redactedMask.push(true);
      redactedCount += 1;
      if (!PEM_END.test(original)) inPemBlock = true;
      continue;
    }

    let next = redactSourceText(original);
    next = next.replace(JWT_TOKEN, '[redacted-jwt]');
    next = next.replace(PROVIDER_TOKEN, '[redacted-token]');
    next = next.replace(CREDENTIAL_URL, '$1://[redacted-credentials]@');
    next = next.replace(
      HARDCODED_SECRET_ASSIGNMENT,
      (full, prefix: string, quote: string, value: string) => {
        if (value.startsWith('[redacted') || /^\$\{[^}]+\}$/.test(value)) return full;
        return `${prefix}${quote}[redacted-secret]${quote}`;
      },
    );

    const changed = next !== original;
    if (changed) redactedCount += 1;
    redactedMask.push(changed);
    output.push(next);
  }

  return { lines: output, redactedCount, redactedMask };
}
