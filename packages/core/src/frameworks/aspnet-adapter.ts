import fs from 'node:fs';
import path from 'node:path';
import type { AdapterDiagnostic, ExtractedBackendRoute } from './adapter.js';

export interface AspNetDiRegistration {
  readonly lifetime: 'Scoped' | 'Transient' | 'Singleton';
  readonly interfaceName: string;
  readonly implementationName: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

export interface AspNetServiceDependency {
  readonly controllerName: string;
  readonly serviceType: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

export interface AspNetAnalysisResult {
  readonly filesScanned: readonly string[];
  readonly routes: readonly ExtractedBackendRoute[];
  readonly diRegistrations: readonly AspNetDiRegistration[];
  readonly serviceDependencies: readonly AspNetServiceDependency[];
  readonly diagnostics: readonly AdapterDiagnostic[];
  readonly limitationsNote: string;
}

const EXCLUDED_DIRS = new Set(['bin', 'obj', '.git', 'node_modules', 'dist', 'build', 'TestResults']);

const ASPNET_LIMITATIONS_NOTE =
  'Narrowly scoped token-aware static C# subset (no .NET SDK execution). Supports direct literal [Route]/[Http*] controller attributes, literal MapGet/Post/Put/Patch/Delete/MapGroup calls, [Authorize]/[AllowAnonymous], direct constructor service interfaces, and AddScoped/Transient/Singleton<I, T>(). Inherited controllers, custom attributes, partial classes, and semantic Roslyn resolution are explicitly unsupported.';

/**
 * Narrowly scoped, comment-safe token-aware static extractor for ASP.NET Core C# files.
 * Never executes C#, never invokes `dotnet`, and never claims Roslyn-equivalent semantics.
 */
export function analyzeAspNetCoreSubset(options: {
  readonly projectRoot: string;
  readonly backendRoot: string;
}): AspNetAnalysisResult {
  const projectRoot = path.resolve(options.projectRoot);
  const backendRoot = path.resolve(options.backendRoot);
  const realRoot = fs.realpathSync(backendRoot);

  const csFiles = listCSharpFiles(backendRoot, realRoot);
  const filesScanned: string[] = [];
  const routes: ExtractedBackendRoute[] = [];
  const diRegistrations: AspNetDiRegistration[] = [];
  const serviceDependencies: AspNetServiceDependency[] = [];
  const diagnostics: AdapterDiagnostic[] = [];

  for (const absFile of csFiles) {
    const rel = path.relative(projectRoot, absFile).replaceAll('\\', '/');
    filesScanned.push(rel);
    const raw = fs.readFileSync(absFile, 'utf8');
    const clean = stripCSharpCommentsPreservingLines(raw);

    extractControllerRoutes(clean, rel, routes, serviceDependencies, diagnostics);
    extractMinimalApiRoutes(clean, rel, routes, diagnostics);
    extractDiRegistrations(clean, rel, diRegistrations);
  }

  return {
    filesScanned: filesScanned.sort((a, b) => a.localeCompare(b)),
    routes: routes.sort((a, b) => a.id.localeCompare(b.id)),
    diRegistrations: diRegistrations.sort(
      (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.interfaceName.localeCompare(b.interfaceName),
    ),
    serviceDependencies: serviceDependencies.sort(
      (a, b) => a.controllerName.localeCompare(b.controllerName) || a.serviceType.localeCompare(b.serviceType),
    ),
    diagnostics: diagnostics.sort(
      (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.code.localeCompare(b.code),
    ),
    limitationsNote: ASPNET_LIMITATIONS_NOTE,
  };
}

function listCSharpFiles(dir: string, realRoot: string, depth = 0): string[] {
  if (depth > 8) return [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      out.push(...listCSharpFiles(full, realRoot, depth + 1));
    } else if (entry.isFile() && entry.name.endsWith('.cs') && !entry.name.endsWith('.g.cs')) {
      try {
        const real = fs.realpathSync(full);
        const rel = path.relative(realRoot, real);
        if (!rel.startsWith('..') && !path.isAbsolute(rel)) out.push(full);
      } catch {
        // skip unreadable
      }
    }
  }
  return out;
}

/**
 * Finite-state comment stripper preserving newlines so 1-based line numbers remain exact.
 * Keeps string literals intact while replacing // and /* ... *\/ comments with spaces.
 */
export function stripCSharpCommentsPreservingLines(source: string): string {
  let out = '';
  let i = 0;
  const n = source.length;
  let state: 'code' | 'line-comment' | 'block-comment' | 'string' | 'verbatim-string' | 'char' = 'code';

  while (i < n) {
    const ch = source[i]!;
    const next = i + 1 < n ? source[i + 1]! : '';

    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line-comment';
        out += '  ';
        i += 2;
        continue;
      }
      if (ch === '/' && next === '*') {
        state = 'block-comment';
        out += '  ';
        i += 2;
        continue;
      }
      if (ch === '@' && next === '"') {
        state = 'verbatim-string';
        out += '@"';
        i += 2;
        continue;
      }
      if (ch === '"') {
        state = 'string';
        out += ch;
        i += 1;
        continue;
      }
      if (ch === "'") {
        state = 'char';
        out += ch;
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
    } else if (state === 'line-comment') {
      if (ch === '\n') {
        state = 'code';
        out += '\n';
      } else {
        out += ' ';
      }
      i += 1;
    } else if (state === 'block-comment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        out += '  ';
        i += 2;
        continue;
      }
      out += ch === '\n' ? '\n' : ' ';
      i += 1;
    } else if (state === 'string') {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '"') state = 'code';
      i += 1;
    } else if (state === 'verbatim-string') {
      out += ch;
      if (ch === '"' && next === '"') {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '"') state = 'code';
      i += 1;
    } else {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") state = 'code';
      i += 1;
    }
  }
  return out;
}

function lineAtOffset(source: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lastNl = -1;
  for (let i = 0; i < offset && i < source.length; i += 1) {
    if (source[i] === '\n') {
      line += 1;
      lastNl = i;
    }
  }
  return { line, column: offset - lastNl };
}

function extractControllerRoutes(
  source: string,
  file: string,
  routes: ExtractedBackendRoute[],
  serviceDeps: AspNetServiceDependency[],
  diagnostics: AdapterDiagnostic[],
): void {
  const classRe =
    /((?:\[(?:"(?:\\.|[^"])*"|[^\]])*\]\s*)*)(?:public|internal)\s+(?:sealed\s+|abstract\s+)?(partial\s+)?class\s+(\w+)(<[^>]+>)?\s*(?::\s*([^{]+))?\s*\{/g;

  for (const m of source.matchAll(classRe)) {
    const attrBlock = m[1] ?? '';
    const isPartial = Boolean(m[2]);
    const className = m[3]!;
    const genericArgs = m[4];
    const baseList = m[5] ?? '';
    const classOffset = m.index ?? 0;
    const classPos = lineAtOffset(source, classOffset);

    const isController =
      /\[ApiController\]/.test(attrBlock) ||
      /Controller(?:Base)?\b/.test(baseList) ||
      /\[Route\s*\(/.test(attrBlock);
    if (!isController) continue;

    if (isPartial || genericArgs) {
      diagnostics.push({
        framework: 'aspnet-core',
        severity: 'warning',
        code: 'ASPNET_UNSUPPORTED_CLASS_SHAPE',
        file,
        line: classPos.line,
        column: classPos.column,
        message: `${className} uses ${isPartial ? 'partial class' : 'generic controller'} syntax; full route/inheritance resolution requires a Roslyn semantic analyzer.`,
        provenance: 'unresolved',
        evidence: [`class ${className} ${file}:${classPos.line}:${classPos.column}`],
      });
    }

    const controllerToken = className.replace(/Controller$/, '').toLowerCase();
    let classPrefix = '';
    const routeAttrMatch = /\[Route\s*\(\s*"([^"]*)"\s*\)\]/.exec(attrBlock);
    if (routeAttrMatch?.[1] !== undefined) {
      classPrefix = routeAttrMatch[1].replace(/\[controller\]/gi, controllerToken);
    } else if (/\[Route\s*\(/.test(attrBlock)) {
      diagnostics.push({
        framework: 'aspnet-core',
        severity: 'warning',
        code: 'ASPNET_DYNAMIC_ROUTE_ATTRIBUTE',
        file,
        line: classPos.line,
        column: classPos.column,
        message: `[Route(...)] on ${className} does not use a plain string literal and was not evaluated.`,
        provenance: 'unresolved',
        evidence: [`[Route] ${file}:${classPos.line}:${classPos.column}`],
      });
      continue;
    }

    const classAuth = extractCSharpAuth(attrBlock);
    const bodyStart = classOffset + m[0].length;
    const bodyEnd = findMatchingBrace(source, bodyStart - 1);
    const classBody = source.slice(bodyStart, bodyEnd);

    // Constructor DI interfaces (`IXxxService` or `XxxService`)
    const ctorRe = new RegExp(`public\\s+${className}\\s*\\(([^)]*)\\)`, 'g');
    const injectedServices: string[] = [];
    for (const cm of classBody.matchAll(ctorRe)) {
      const params = cm[1] ?? '';
      for (const part of params.split(',')) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const pm = /^([A-Za-z_][\w.<>]*)\s+\w+/.exec(trimmed);
        if (pm?.[1]) {
          const svcType = pm[1].replace(/<.*>$/, '');
          if (/Service$|Repository$|Handler$|Store$|^I[A-Z]/.test(svcType)) {
            injectedServices.push(svcType);
            const cPos = lineAtOffset(source, bodyStart + (cm.index ?? 0));
            serviceDeps.push({
              controllerName: className,
              serviceType: svcType,
              file,
              line: cPos.line,
              column: cPos.column,
            });
          }
        }
      }
    }

    // Action methods with [HttpGet/Post/Put/Patch/Delete]
    const actionRe =
      /((?:\[(?:"(?:\\.|[^"])*"|[^\]])*\]\s*)+)(?:public)\s+(?:async\s+)?([A-Za-z_][\w.<>,\s?]*?)\s+(\w+)\s*\(([^)]*)\)/g;
    for (const am of classBody.matchAll(actionRe)) {
      const mAttrs = am[1] ?? '';
      const retTypeText = (am[2] ?? '').trim();
      const actionName = am[3]!;
      const paramsText = am[4] ?? '';
      const httpMatch = /\[Http(Get|Post|Put|Patch|Delete)(?:\s*\(\s*([^)]*)\s*\))?\]/.exec(mAttrs);
      if (!httpMatch) continue;

      const method = httpMatch[1]!.toUpperCase();
      const rawArg = (httpMatch[2] ?? '').trim();
      const absOffset = bodyStart + (am.index ?? 0);
      const pos = lineAtOffset(source, absOffset);

      let methodTemplate = '';
      if (rawArg.length > 0) {
        const lit = /^"([^"]*)"$/.exec(rawArg);
        if (!lit) {
          diagnostics.push({
            framework: 'aspnet-core',
            severity: 'warning',
            code: 'ASPNET_DYNAMIC_HTTP_TEMPLATE',
            file,
            line: pos.line,
            column: pos.column,
            message: `[Http${httpMatch[1]}(${rawArg})] on ${className}.${actionName} uses a non-literal template and was not guessed.`,
            provenance: 'unresolved',
            evidence: [`[Http${httpMatch[1]}] ${file}:${pos.line}:${pos.column}`],
          });
          continue;
        }
        methodTemplate = lit[1]!.replace(/\[action\]/gi, actionName.toLowerCase());
      }

      const combined = joinAspNetPath(classPrefix, methodTemplate);
      const canonicalPath = normalizeAspNetRouteConstraints(combined);
      const routeParams = [...canonicalPath.matchAll(/\{([^}]+)\}/g)].map((r) => r[1]!);
      const authMetadata = [...new Set([...classAuth, ...extractCSharpAuth(mAttrs)])].sort();

      const fromBodyMatch = /\[FromBody\]\s*([A-Za-z_][\w.<>]*)\s+\w+/.exec(paramsText);
      const responseTypeName = extractAspNetResponseType(retTypeText);

      routes.push({
        id: `backend:endpoint:aspnet-core:${file}:${className}.${actionName}`,
        framework: 'aspnet-core',
        method,
        rawPath: combined,
        canonicalPath,
        controllerName: className,
        handlerName: actionName,
        file,
        line: pos.line,
        column: pos.column,
        provenance: 'inferred',
        confidence: 'medium',
        routeParams,
        guards: authMetadata.filter((a) => a.startsWith('[Authorize')),
        authMetadata,
        swaggerTags: [className.replace(/Controller$/, '')],
        ...(fromBodyMatch?.[1]
          ? {
              requestBodyDto: {
                name: fromBodyMatch[1],
                role: 'request-body',
                file,
                line: pos.line,
                column: pos.column,
                declaredBy: 'type-annotation',
                fields: [],
              },
            }
          : {}),
        ...(responseTypeName
          ? {
              responseDto: {
                name: responseTypeName,
                role: 'response',
                file,
                line: pos.line,
                column: pos.column,
                declaredBy: 'type-annotation',
                fields: [],
              },
            }
          : {}),
        serviceDependencies: [...new Set(injectedServices)].sort(),
        evidence: [
          `aspnet-subset [Http${httpMatch[1]}] ${file}:${pos.line}:${pos.column}`,
          `controller ${className}`,
        ],
      });
    }
  }
}

function extractMinimalApiRoutes(
  source: string,
  file: string,
  routes: ExtractedBackendRoute[],
  diagnostics: AdapterDiagnostic[],
): void {
  // Track literal `var group = app.MapGroup("/api/...")`
  const groups = new Map<string, string>();
  const groupRe = /(?:var|RouteGroupBuilder)\s+(\w+)\s*=\s*(\w+)\.MapGroup\s*\(\s*"([^"]*)"\s*\)/g;
  for (const gm of source.matchAll(groupRe)) {
    const varName = gm[1]!;
    const parentVar = gm[2]!;
    const prefix = gm[3]!;
    const parentPrefix = groups.get(parentVar) ?? '';
    groups.set(varName, joinAspNetPath(parentPrefix, prefix));
  }

  const mapRe = /(\w+)\.Map(Get|Post|Put|Patch|Delete)\s*\(\s*([^,)]+)\s*,/g;
  for (const mm of source.matchAll(mapRe)) {
    const receiver = mm[1]!;
    const method = mm[2]!.toUpperCase();
    const rawArg = mm[3]!.trim();
    const pos = lineAtOffset(source, mm.index ?? 0);
    const lit = /^"([^"]*)"$/.exec(rawArg);
    if (!lit) {
      diagnostics.push({
        framework: 'aspnet-core',
        severity: 'warning',
        code: 'ASPNET_DYNAMIC_MINIMAL_API_ROUTE',
        file,
        line: pos.line,
        column: pos.column,
        message: `${receiver}.Map${mm[2]}(${rawArg}, ...) does not use a static string literal and was not guessed.`,
        provenance: 'unresolved',
        evidence: [`Map${mm[2]} ${file}:${pos.line}:${pos.column}`],
      });
      continue;
    }

    const groupPrefix = groups.get(receiver) ?? '';
    const combined = joinAspNetPath(groupPrefix, lit[1]!, false);
    const canonicalPath = normalizeAspNetRouteConstraints(combined);
    const routeParams = [...canonicalPath.matchAll(/\{([^}]+)\}/g)].map((r) => r[1]!);

    // Check chained `.RequireAuthorization(...)` on nearby lines
    const tailSlice = source.slice(mm.index ?? 0, (mm.index ?? 0) + 300);
    const authMetadata: string[] = [];
    if (/\.RequireAuthorization\s*\(/.test(tailSlice)) authMetadata.push('RequireAuthorization');
    if (/\.AllowAnonymous\s*\(/.test(tailSlice)) authMetadata.push('AllowAnonymous');

    routes.push({
      id: `backend:endpoint:aspnet-core:${file}:MinimalApi.${method}_${pos.line}`,
      framework: 'aspnet-core',
      method,
      rawPath: combined,
      canonicalPath,
      controllerName: groupPrefix ? `MapGroup(${groupPrefix})` : 'MinimalApi',
      handlerName: `Map${mm[2]}:${pos.line}`,
      file,
      line: pos.line,
      column: pos.column,
      provenance: 'inferred',
      confidence: 'medium',
      routeParams,
      guards: authMetadata.filter((a) => a === 'RequireAuthorization'),
      authMetadata,
      swaggerTags: [],
      serviceDependencies: [],
      evidence: [`aspnet-subset ${receiver}.Map${mm[2]} ${file}:${pos.line}:${pos.column}`],
    });
  }
}

function extractDiRegistrations(
  source: string,
  file: string,
  out: AspNetDiRegistration[],
): void {
  const diRe = /\.Add(Scoped|Transient|Singleton)\s*<\s*([A-Za-z_][\w.]*)\s*,\s*([A-Za-z_][\w.]*)\s*>\s*\(/g;
  for (const m of source.matchAll(diRe)) {
    const pos = lineAtOffset(source, m.index ?? 0);
    out.push({
      lifetime: m[1]! as AspNetDiRegistration['lifetime'],
      interfaceName: m[2]!,
      implementationName: m[3]!,
      file,
      line: pos.line,
      column: pos.column,
    });
  }
}

function extractCSharpAuth(attrBlock: string): string[] {
  const out: string[] = [];
  for (const m of attrBlock.matchAll(/\[(Authorize(?:\([^)]*\))?|AllowAnonymous)\]/g)) {
    if (m[1]) out.push(`[${m[1]}]`);
  }
  return out;
}

function extractAspNetResponseType(retTypeText: string): string | undefined {
  const inner =
    /ActionResult<\s*([A-Za-z_][\w]*)\s*>/.exec(retTypeText) ??
    /Results<[^>]*Ok<\s*([A-Za-z_][\w]*)\s*>>/.exec(retTypeText) ??
    /Task<\s*([A-Za-z_][\w]*)\s*>/.exec(retTypeText);
  const candidate = inner?.[1];
  if (!candidate || ['IActionResult', 'ActionResult', 'IResult', 'Task', 'void', 'string', 'int', 'bool'].includes(candidate)) {
    return undefined;
  }
  return candidate;
}

function joinAspNetPath(prefix: string, suffix: string, allowAbsoluteOverride = true): string {
  if (allowAbsoluteOverride && suffix.startsWith('/')) return suffix;
  const segs = [...prefix.split('/'), ...suffix.split('/')].filter((s) => s.length > 0);
  return `/${segs.join('/')}`;
}

function normalizeAspNetRouteConstraints(raw: string): string {
  // Turn `{id:guid}` or `{id:int}` into OpenAPI `{id}`
  return raw.replace(/\{([A-Za-z_]\w*):[^}]+\}/g, '{$1}');
}

function findMatchingBrace(source: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return source.length;
}
