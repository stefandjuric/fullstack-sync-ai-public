import fs from 'node:fs';
import path from 'node:path';
import { sha256OfFileBytes } from '../identity.js';
import { resolveContainedPath } from '../path-safety.js';
import type { ProviderDiagnostic, SourceSpan } from '../types.js';

/**
 * Bounded read-only CDS declaration index (F15.3.1).
 * Lexical / brace-aware only — not a full CDS grammar or compiler.
 */

export const CDS_INDEX_DECLARATION_KINDS = [
  'namespace',
  'entity',
  'projection',
  'service',
  'type',
  'aspect',
  'action',
  'function',
  'element',
  'event',
  'extend',
  'annotate',
] as const;
export type CdsIndexDeclarationKind = (typeof CDS_INDEX_DECLARATION_KINDS)[number];

export interface CdsIndexedDeclaration {
  readonly file: string;
  readonly kind: CdsIndexDeclarationKind;
  readonly localName: string;
  readonly qualifiedName: string;
  readonly owningScope?: string;
  readonly nameToken: SourceSpan;
  readonly declarationSpan?: SourceSpan;
  readonly fingerprint: string;
}

export interface CdsSourceIndex {
  readonly declarations: readonly CdsIndexedDeclaration[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly filesExamined: number;
  readonly truncated: boolean;
}

export interface BuildCdsSourceIndexOptions {
  readonly projectRoot: string;
  readonly maxBytesPerFile?: number;
  readonly maxFiles?: number;
  readonly maxDepth?: number;
  readonly maxDeclarations?: number;
}

const EXCLUDED_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.fssync',
  '.local',
  'coverage',
  'tmp',
  'temp',
]);

const TOP_LEVEL_KINDS = new Set([
  'entity',
  'service',
  'type',
  'aspect',
  'action',
  'function',
  'event',
  'namespace',
  'annotate',
  'extend',
  'using',
  'context',
]);

interface Pos {
  readonly offset: number;
  readonly line: number;
  readonly column: number;
}

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_@]/.test(ch);
}

function isIdentCont(ch: string): boolean {
  return /[A-Za-z0-9_@.]/.test(ch);
}

function advancePos(text: string, from: number, to: number, start: Pos): Pos {
  let { line, column } = start;
  for (let i = from; i < to; i += 1) {
    if (text[i] === '\n') {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { offset: to, line, column };
}

function skipTrivia(text: string, pos: Pos): Pos {
  let i = pos.offset;
  let line = pos.line;
  let column = pos.column;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i += 1;
      column += 1;
      continue;
    }
    if (ch === '\n') {
      i += 1;
      line += 1;
      column = 1;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      i += 2;
      column += 2;
      while (i < text.length && text[i] !== '\n') {
        i += 1;
        column += 1;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      i += 2;
      column += 2;
      while (i < text.length) {
        if (text[i] === '*' && text[i + 1] === '/') {
          i += 2;
          column += 2;
          break;
        }
        if (text[i] === '\n') {
          i += 1;
          line += 1;
          column = 1;
        } else {
          i += 1;
          column += 1;
        }
      }
      continue;
    }
    break;
  }
  return { offset: i, line, column };
}

function readIdentifier(text: string, pos: Pos): { readonly ident: string; readonly end: Pos } | null {
  const start = skipTrivia(text, pos);
  if (start.offset >= text.length || !isIdentStart(text[start.offset]!)) return null;
  let i = start.offset + 1;
  let column = start.column + 1;
  let line = start.line;
  while (i < text.length && isIdentCont(text[i]!)) {
    if (text[i] === '\n') {
      // Identifiers do not contain newlines in supported subset.
      break;
    }
    i += 1;
    column += 1;
  }
  return {
    ident: text.slice(start.offset, i),
    end: { offset: i, line, column },
  };
}

function readQuotedIdent(text: string, pos: Pos): { readonly ident: string; readonly end: Pos } | null {
  const start = skipTrivia(text, pos);
  if (text[start.offset] !== '"') return null;
  let i = start.offset + 1;
  let column = start.column + 1;
  let line = start.line;
  let value = '';
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '"') {
      if (text[i + 1] === '"') {
        value += '"';
        i += 2;
        column += 2;
        continue;
      }
      return {
        ident: value,
        end: { offset: i + 1, line, column: column + 1 },
      };
    }
    if (ch === '\n') {
      return null;
    }
    value += ch;
    i += 1;
    column += 1;
  }
  return null;
}

function readName(text: string, pos: Pos): {
  readonly name: string;
  readonly nameStart: Pos;
  readonly nameEnd: Pos;
} | null {
  const start = skipTrivia(text, pos);
  const quoted = readQuotedIdent(text, start);
  if (quoted) {
    return { name: quoted.ident, nameStart: start, nameEnd: quoted.end };
  }
  const ident = readIdentifier(text, start);
  if (!ident) return null;
  // Strip leading @ annotations that may have been misread — callers skip annotations separately.
  return { name: ident.ident, nameStart: start, nameEnd: ident.end };
}

/**
 * Scan from `from` to the matching closer for `{` / `(` / `[`,
 * respecting strings and comments. Returns the position after the closer.
 */
export function scanBalancedEnd(text: string, openPos: Pos, openChar: '{' | '(' | '['): Pos | null {
  const closeChar = openChar === '{' ? '}' : openChar === '(' ? ')' : ']';
  let depth = 0;
  let i = openPos.offset;
  let line = openPos.line;
  let column = openPos.column;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < text.length) {
    const ch = text[i]!;
    const next = text[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      i += 1;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
        column += 2;
        continue;
      }
      if (ch === '\n') {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      i += 1;
      continue;
    }
    if (inSingle) {
      if (ch === '\\' && next) {
        i += 2;
        column += 2;
        continue;
      }
      if (ch === "'") {
        inSingle = false;
      }
      if (ch === '\n') {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      i += 1;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') {
        i += 2;
        column += 2;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
      }
      if (ch === '\n') {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 2;
      column += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      column += 2;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      i += 1;
      column += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      i += 1;
      column += 1;
      continue;
    }

    if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) {
        // Inclusive end column of the closer.
        return { offset: i + 1, line, column: column + 1 };
      }
    }

    if (ch === '\n') {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
    i += 1;
  }
  return null;
}

function spanFrom(start: Pos, endInclusiveCharPos: Pos): SourceSpan {
  // endInclusiveCharPos.column is already one past the last character (exclusive end).
  // Convert to inclusive end column for SourceSpan.
  const endColumn = Math.max(1, endInclusiveCharPos.column - 1);
  return {
    startLine: start.line,
    startColumn: start.column,
    endLine: endInclusiveCharPos.line,
    endColumn,
  };
}

function nameTokenSpan(nameStart: Pos, nameEnd: Pos): SourceSpan {
  return spanFrom(nameStart, nameEnd);
}

function qualify(namespace: string | undefined, owningScope: string | undefined, local: string): string {
  if (owningScope) return `${owningScope}.${local}`;
  if (namespace) return `${namespace}.${local}`;
  return local;
}

function skipAnnotations(text: string, pos: Pos): Pos {
  let cur = skipTrivia(text, pos);
  while (text[cur.offset] === '@') {
    const ident = readIdentifier(text, cur);
    if (!ident) break;
    cur = skipTrivia(text, ident.end);
    if (text[cur.offset] === '(' || text[cur.offset] === '{') {
      const open = text[cur.offset] as '{' | '(';
      const end = scanBalancedEnd(text, cur, open);
      if (!end) return cur;
      cur = skipTrivia(text, end);
    }
  }
  return cur;
}

function parseElementLike(
  text: string,
  pos: Pos,
  file: string,
  fingerprint: string,
  owningScope: string,
  out: CdsIndexedDeclaration[],
  maxDeclarations: number,
): Pos {
  let cur = skipAnnotations(text, pos);
  if (out.length >= maxDeclarations) return cur;
  const keyTok = readIdentifier(text, cur);
  let afterKey = cur;
  if (keyTok && keyTok.ident === 'key') {
    afterKey = keyTok.end;
  }
  const name = readName(text, afterKey);
  if (!name || TOP_LEVEL_KINDS.has(name.name) || name.name === 'key') {
    // Not an element — advance one token to avoid infinite loops.
    const any = readIdentifier(text, cur) ?? readQuotedIdent(text, cur);
    return any ? any.end : advancePos(text, cur.offset, Math.min(text.length, cur.offset + 1), cur);
  }

  const afterName = skipTrivia(text, name.nameEnd);
  if (text[afterName.offset] !== ':') {
    return name.nameEnd;
  }

  // Find terminating `;` or nested `{...};` for structured elements.
  let scan = afterName;
  let declarationEnd: Pos | null = null;
  while (scan.offset < text.length) {
    const ch = text[scan.offset]!;
    if (ch === '{') {
      const bodyEnd = scanBalancedEnd(text, scan, '{');
      if (!bodyEnd) break;
      scan = skipTrivia(text, bodyEnd);
      if (text[scan.offset] === ';') {
        declarationEnd = { offset: scan.offset + 1, line: scan.line, column: scan.column + 1 };
      }
      break;
    }
    if (ch === ';') {
      declarationEnd = { offset: scan.offset + 1, line: scan.line, column: scan.column + 1 };
      break;
    }
    if (ch === '}') {
      // End of parent body without semicolon — unsupported element form.
      break;
    }
    // Skip strings/comments inside the type clause.
    if (ch === "'" || ch === '"') {
      const open = scan;
      const quote = ch;
      let i = open.offset + 1;
      let line = open.line;
      let column = open.column + 1;
      while (i < text.length) {
        if (text[i] === quote) {
          if (quote === '"' && text[i + 1] === '"') {
            i += 2;
            column += 2;
            continue;
          }
          i += 1;
          column += 1;
          break;
        }
        if (text[i] === '\n') {
          line += 1;
          column = 1;
        } else {
          column += 1;
        }
        i += 1;
      }
      scan = { offset: i, line, column };
      continue;
    }
    if (ch === '/' && text[scan.offset + 1] === '/') {
      scan = skipTrivia(text, scan);
      continue;
    }
    if (ch === '/' && text[scan.offset + 1] === '*') {
      scan = skipTrivia(text, scan);
      continue;
    }
    if (ch === '\n') {
      scan = { offset: scan.offset + 1, line: scan.line + 1, column: 1 };
    } else {
      scan = { offset: scan.offset + 1, line: scan.line, column: scan.column + 1 };
    }
  }

  const keywordStart = keyTok && keyTok.ident === 'key' ? keyTok : name.nameStart;
  // For elements, declaration starts at the name (or `key`).
  const declStart =
    keyTok && keyTok.ident === 'key'
      ? { offset: keyTok.end.offset - 3, line: keyTok.end.line, column: keyTok.end.column - 3 }
      : name.nameStart;
  // Prefer actual key token start when present.
  const elementStart = (() => {
    if (!(keyTok && keyTok.ident === 'key')) return name.nameStart;
    // Recompute key start from end-3 is fragile; re-read from cur.
    const k = skipAnnotations(text, pos);
    return k;
  })();

  out.push({
    file,
    kind: 'element',
    localName: name.name,
    qualifiedName: `${owningScope}.${name.name}`,
    owningScope,
    nameToken: nameTokenSpan(name.nameStart, name.nameEnd),
    declarationSpan: declarationEnd ? spanFrom(elementStart, declarationEnd) : undefined,
    fingerprint,
  });

  void keywordStart;
  void declStart;
  return declarationEnd ?? name.nameEnd;
}

function parseBodyDeclarations(
  text: string,
  bodyOpen: Pos,
  bodyClose: Pos,
  file: string,
  fingerprint: string,
  owningScope: string,
  bodyKind: 'entity' | 'service' | 'aspect' | 'type',
  out: CdsIndexedDeclaration[],
  maxDeclarations: number,
): void {
  let cur: Pos = { offset: bodyOpen.offset + 1, line: bodyOpen.line, column: bodyOpen.column + 1 };
  while (cur.offset < bodyClose.offset && out.length < maxDeclarations) {
    cur = skipAnnotations(text, cur);
    if (cur.offset >= bodyClose.offset) break;

    const ident = readIdentifier(text, cur);
    if (!ident) {
      // Skip unknown character.
      cur = advancePos(text, cur.offset, Math.min(bodyClose.offset, cur.offset + 1), cur);
      continue;
    }

    if (bodyKind === 'service' && (ident.ident === 'entity' || ident.ident === 'action' || ident.ident === 'function')) {
      const parsed = parseTopDeclaration(
        text,
        cur,
        file,
        fingerprint,
        undefined,
        owningScope,
        out,
        maxDeclarations,
      );
      cur = parsed;
      continue;
    }

    if (ident.ident === 'action' || ident.ident === 'function') {
      const parsed = parseTopDeclaration(
        text,
        cur,
        file,
        fingerprint,
        undefined,
        owningScope,
        out,
        maxDeclarations,
      );
      cur = parsed;
      continue;
    }

    // Element-like.
    cur = parseElementLike(text, cur, file, fingerprint, owningScope, out, maxDeclarations);
  }
}

function parseTopDeclaration(
  text: string,
  pos: Pos,
  file: string,
  fingerprint: string,
  namespace: string | undefined,
  owningScope: string | undefined,
  out: CdsIndexedDeclaration[],
  maxDeclarations: number,
): Pos {
  let cur = skipAnnotations(text, pos);
  const keyword = readIdentifier(text, cur);
  if (!keyword) {
    return advancePos(text, cur.offset, Math.min(text.length, cur.offset + 1), cur);
  }

  const kw = keyword.ident;
  if (kw === 'using') {
    // Skip until semicolon.
    let scan = keyword.end;
    while (scan.offset < text.length && text[scan.offset] !== ';') {
      if (text[scan.offset] === '{') {
        const end = scanBalancedEnd(text, scan, '{');
        if (!end) return keyword.end;
        scan = end;
        continue;
      }
      scan = advancePos(text, scan.offset, scan.offset + 1, scan);
    }
    if (text[scan.offset] === ';') {
      return { offset: scan.offset + 1, line: scan.line, column: scan.column + 1 };
    }
    return scan;
  }

  if (kw === 'annotate' || kw === 'extend') {
    const name = readName(text, keyword.end);
    let scan = name ? name.nameEnd : keyword.end;
    let bodyEnd: Pos | null = null;
    while (scan.offset < text.length) {
      if (text[scan.offset] === '{') {
        bodyEnd = scanBalancedEnd(text, scan, '{');
        scan = bodyEnd ?? scan;
        break;
      }
      if (text[scan.offset] === ';') {
        bodyEnd = { offset: scan.offset + 1, line: scan.line, column: scan.column + 1 };
        scan = bodyEnd;
        break;
      }
      scan = advancePos(text, scan.offset, scan.offset + 1, scan);
    }
    if (name && out.length < maxDeclarations) {
      const qn = name.name;
      out.push({
        file,
        kind: kw === 'extend' ? 'extend' : 'annotate',
        localName: qn.includes('.') ? qn.slice(qn.lastIndexOf('.') + 1) : qn,
        qualifiedName: qn,
        nameToken: nameTokenSpan(name.nameStart, name.nameEnd),
        declarationSpan: spanFrom(cur, bodyEnd ?? scan),
        fingerprint,
      });
    }
    return bodyEnd ?? scan;
  }

  if (kw === 'namespace') {
    const name = readName(text, keyword.end);
    if (!name) return keyword.end;
    const after = skipTrivia(text, name.nameEnd);
    let end = after;
    if (text[after.offset] === ';') {
      end = { offset: after.offset + 1, line: after.line, column: after.column + 1 };
    }
    out.push({
      file,
      kind: 'namespace',
      localName: name.name.includes('.') ? name.name.slice(name.name.lastIndexOf('.') + 1) : name.name,
      qualifiedName: name.name,
      nameToken: nameTokenSpan(name.nameStart, name.nameEnd),
      declarationSpan: spanFrom(cur, end),
      fingerprint,
    });
    return end;
  }

  if (
    !TOP_LEVEL_KINDS.has(kw) ||
    kw === 'namespace' ||
    kw === 'using' ||
    kw === 'annotate' ||
    kw === 'extend'
  ) {
    return keyword.end;
  }

  if (out.length >= maxDeclarations) return keyword.end;

  const name = readName(text, keyword.end);
  if (!name) return keyword.end;

  let kind: CdsIndexDeclarationKind =
    kw === 'entity'
      ? 'entity'
      : kw === 'service'
        ? 'service'
        : kw === 'type'
          ? 'type'
          : kw === 'aspect'
            ? 'aspect'
            : kw === 'action'
              ? 'action'
              : kw === 'function'
                ? 'function'
                : kw === 'event'
                  ? 'event'
                  : 'entity';

  // Projection: entity X as projection on ...
  let scan = skipTrivia(text, name.nameEnd);
  if (kind === 'entity') {
    const asTok = readIdentifier(text, scan);
    if (asTok && asTok.ident === 'as') {
      const projTok = readIdentifier(text, asTok.end);
      if (projTok && projTok.ident === 'projection') {
        kind = 'projection';
        scan = projTok.end;
      }
    }
  }

  // Optional parameters for action/function.
  scan = skipTrivia(text, scan);
  if ((kind === 'action' || kind === 'function') && text[scan.offset] === '(') {
    const paramsEnd = scanBalancedEnd(text, scan, '(');
    if (paramsEnd) scan = paramsEnd;
  }

  // Inheritance / type clause until `{` or `;`.
  let bodyOpen: Pos | null = null;
  let declarationEnd: Pos | null = null;
  while (scan.offset < text.length) {
    const ch = text[scan.offset]!;
    if (ch === '{') {
      bodyOpen = scan;
      const bodyClose = scanBalancedEnd(text, scan, '{');
      if (!bodyClose) {
        declarationEnd = null;
        break;
      }
      declarationEnd = bodyClose;
      break;
    }
    if (ch === ';') {
      declarationEnd = { offset: scan.offset + 1, line: scan.line, column: scan.column + 1 };
      break;
    }
    if (ch === "'" || ch === '"') {
      // Skip string.
      const quote = ch;
      let i = scan.offset + 1;
      let line = scan.line;
      let column = scan.column + 1;
      while (i < text.length) {
        if (text[i] === quote) {
          if (quote === '"' && text[i + 1] === '"') {
            i += 2;
            column += 2;
            continue;
          }
          i += 1;
          column += 1;
          break;
        }
        if (text[i] === '\n') {
          line += 1;
          column = 1;
        } else {
          column += 1;
        }
        i += 1;
      }
      scan = { offset: i, line, column };
      continue;
    }
    if (ch === '/' && (text[scan.offset + 1] === '/' || text[scan.offset + 1] === '*')) {
      scan = skipTrivia(text, scan);
      continue;
    }
    scan = advancePos(text, scan.offset, scan.offset + 1, scan);
  }

  const qn = qualify(namespace, owningScope, name.name);
  const decl: CdsIndexedDeclaration = {
    file,
    kind,
    localName: name.name,
    qualifiedName: qn,
    owningScope,
    nameToken: nameTokenSpan(name.nameStart, name.nameEnd),
    declarationSpan: declarationEnd ? spanFrom(cur, declarationEnd) : undefined,
    fingerprint,
  };
  out.push(decl);

  if (bodyOpen && declarationEnd && (kind === 'entity' || kind === 'projection' || kind === 'service' || kind === 'aspect' || kind === 'type')) {
    parseBodyDeclarations(
      text,
      bodyOpen,
      declarationEnd,
      file,
      fingerprint,
      qn,
      kind === 'projection' ? 'entity' : kind,
      out,
      maxDeclarations,
    );
  }

  // Bound ops parameters as nested? Parameters stay inside declaration span only.
  return declarationEnd ?? name.nameEnd;
}

function indexCdsText(
  text: string,
  file: string,
  fingerprint: string,
  maxDeclarations: number,
): { readonly declarations: CdsIndexedDeclaration[]; readonly namespace?: string } {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const out: CdsIndexedDeclaration[] = [];
  let cur: Pos = { offset: 0, line: 1, column: 1 };
  let namespace: string | undefined;

  while (cur.offset < normalized.length && out.length < maxDeclarations) {
    cur = skipTrivia(normalized, cur);
    if (cur.offset >= normalized.length) break;
    const before = cur.offset;
    const ident = readIdentifier(normalized, cur);
    if (!ident) {
      cur = advancePos(normalized, cur.offset, cur.offset + 1, cur);
      continue;
    }
    if (ident.ident === 'namespace') {
      const after = parseTopDeclaration(
        normalized,
        cur,
        file,
        fingerprint,
        namespace,
        undefined,
        out,
        maxDeclarations,
      );
      const nsDecl = out.filter((d) => d.kind === 'namespace').at(-1);
      if (nsDecl) namespace = nsDecl.qualifiedName;
      cur = after;
    } else {
      cur = parseTopDeclaration(
        normalized,
        cur,
        file,
        fingerprint,
        namespace,
        undefined,
        out,
        maxDeclarations,
      );
    }
    if (cur.offset === before) {
      cur = advancePos(normalized, cur.offset, cur.offset + 1, cur);
    }
  }

  return { declarations: out, namespace };
}

function walkCdsFiles(
  projectRoot: string,
  absoluteDir: string,
  depth: number,
  maxDepth: number,
  maxFiles: number,
  files: string[],
  examined: { count: number },
): void {
  if (files.length >= maxFiles || depth > maxDepth) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(absoluteDir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (files.length >= maxFiles) return;
    if (entry.name === '.' || entry.name === '..') continue;
    if (entry.isDirectory() && EXCLUDED_DIR_NAMES.has(entry.name)) continue;
    const absolute = path.join(absoluteDir, entry.name);
    let real: string;
    try {
      const lst = fs.lstatSync(absolute);
      if (lst.isSymbolicLink()) {
        real = fs.realpathSync(absolute);
        const rootReal = fs.realpathSync(projectRoot);
        if (real !== rootReal && !real.startsWith(rootReal + path.sep)) continue;
      } else {
        real = absolute;
      }
    } catch {
      continue;
    }
    examined.count += 1;
    if (entry.isDirectory() || (fs.existsSync(real) && fs.statSync(real).isDirectory())) {
      walkCdsFiles(projectRoot, real, depth + 1, maxDepth, maxFiles, files, examined);
      continue;
    }
    if (!entry.name.toLowerCase().endsWith('.cds')) continue;
    const contained = resolveContainedPath(projectRoot, path.relative(projectRoot, real));
    if (!contained) continue;
    files.push(contained.relativePosix);
  }
}

/**
 * Build a bounded CDS declaration index under an authorized project root.
 * Read-only. Does not execute a compiler.
 */
export function buildCdsSourceIndex(options: BuildCdsSourceIndexOptions): CdsSourceIndex {
  const maxBytes = options.maxBytesPerFile ?? 1_048_576;
  const maxFiles = options.maxFiles ?? 200;
  const maxDepth = options.maxDepth ?? 8;
  const maxDeclarations = options.maxDeclarations ?? 5_000;
  const diagnostics: ProviderDiagnostic[] = [];
  const relativeFiles: string[] = [];
  const examined = { count: 0 };

  walkCdsFiles(options.projectRoot, options.projectRoot, 0, maxDepth, maxFiles, relativeFiles, examined);
  relativeFiles.sort((a, b) => a.localeCompare(b));

  const declarations: CdsIndexedDeclaration[] = [];
  let truncated = relativeFiles.length >= maxFiles;

  for (const rel of relativeFiles) {
    if (declarations.length >= maxDeclarations) {
      truncated = true;
      break;
    }
    const contained = resolveContainedPath(options.projectRoot, rel);
    if (!contained) continue;
    let bytes: Buffer;
    try {
      const stat = fs.statSync(contained.absolute);
      if (!stat.isFile() || stat.size > maxBytes) {
        if (stat.isFile() && stat.size > maxBytes) {
          diagnostics.push({
            code: 'cds-index-file-oversized',
            severity: 'warning',
            message: `Skipped oversized CDS file ${rel}`,
            stage: 'normalize',
          });
        }
        continue;
      }
      bytes = fs.readFileSync(contained.absolute);
    } catch {
      diagnostics.push({
        code: 'cds-index-file-unreadable',
        severity: 'warning',
        message: `Unreadable CDS file ${rel}`,
        stage: 'normalize',
      });
      continue;
    }
    if (bytes.byteLength > maxBytes) continue;
    const fingerprint = sha256OfFileBytes(bytes);
    const indexed = indexCdsText(bytes.toString('utf8'), rel, fingerprint, maxDeclarations - declarations.length);
    declarations.push(...indexed.declarations);
  }

  declarations.sort((a, b) => {
    const q = a.qualifiedName.localeCompare(b.qualifiedName);
    if (q !== 0) return q;
    const f = a.file.localeCompare(b.file);
    if (f !== 0) return f;
    return a.nameToken.startLine - b.nameToken.startLine || a.nameToken.startColumn - b.nameToken.startColumn;
  });

  diagnostics.sort((a, b) => a.code.localeCompare(b.code) || a.message.localeCompare(b.message));

  return {
    declarations,
    diagnostics,
    filesExamined: examined.count,
    truncated,
  };
}

export function findIndexedCandidates(
  index: CdsSourceIndex,
  query: {
    readonly qualifiedName?: string;
    readonly localName?: string;
    readonly kind?: string;
    readonly file?: string;
  },
): readonly CdsIndexedDeclaration[] {
  const kindAliases = (kind: string | undefined): Set<string> | undefined => {
    if (!kind) return undefined;
    if (kind === 'entity' || kind === 'projection') return new Set(['entity', 'projection']);
    if (kind === 'association' || kind === 'composition' || kind === 'element') {
      return new Set(['element']);
    }
    return new Set([kind]);
  };
  const kinds = kindAliases(query.kind);

  let hits = index.declarations.slice();
  if (query.qualifiedName) {
    const exact = hits.filter((d) => d.qualifiedName === query.qualifiedName);
    if (exact.length > 0) {
      hits = exact;
    } else {
      // Fall back to local name from qualified.
      const local = query.qualifiedName.includes('.')
        ? query.qualifiedName.slice(query.qualifiedName.lastIndexOf('.') + 1)
        : query.qualifiedName;
      hits = hits.filter((d) => d.localName === local || d.qualifiedName === local);
      // When a compiler/file hint exists, never promote other files' short-name hits.
      if (query.file) {
        hits = hits.filter((d) => d.file === query.file);
      }
    }
  } else if (query.localName) {
    hits = hits.filter((d) => d.localName === query.localName);
    if (query.file) {
      hits = hits.filter((d) => d.file === query.file);
    }
  }
  if (kinds) {
    hits = hits.filter((d) => kinds.has(d.kind));
  }
  return hits;
}
