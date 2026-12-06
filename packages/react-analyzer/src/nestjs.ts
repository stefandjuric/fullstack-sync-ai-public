import path from 'node:path';
import {
  Node,
  SyntaxKind,
  type CallExpression,
  type ClassDeclaration,
  type Decorator,
  type Expression,
  type InterfaceDeclaration,
  type MethodDeclaration,
  type SourceFile,
  type TypeAliasDeclaration,
  type TypeNode,
} from 'ts-morph';
import { openFrontendProject, relativePosix } from './project.js';
import type { AnalyzeOptions } from './types.js';

export type NestProvenance = 'observed' | 'inferred' | 'ambiguous' | 'unresolved';

export interface NestDtoField {
  readonly name: string;
  readonly typeText: string;
  readonly kind: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'enum' | 'unknown';
  readonly required: boolean;
  readonly nullable: boolean;
  readonly enumValues?: readonly (string | number | boolean)[];
  readonly validationDecorators: readonly string[];
  readonly swaggerDeclared: boolean;
}

export interface NestDtoInfo {
  readonly name: string;
  readonly role: 'request-body' | 'query' | 'response';
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly declaredBy: 'type-annotation' | 'swagger-decorator' | 'inferred';
  readonly fields: readonly NestDtoField[];
  readonly unresolvedReason?: string;
}

export interface NestEndpoint {
  readonly id: string;
  readonly controllerName: string;
  readonly handlerName: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly httpMethod: string | null;
  readonly rawPath: string | null;
  readonly canonicalPath: string | null;
  readonly provenance: NestProvenance;
  readonly confidence: 'high' | 'medium' | 'low';
  readonly routeParams: readonly string[];
  readonly guards: readonly string[];
  readonly authMetadata: readonly string[];
  readonly swaggerTags: readonly string[];
  readonly swaggerOperationSummary?: string;
  readonly requestBodyDto?: NestDtoInfo;
  readonly queryDto?: NestDtoInfo;
  readonly responseDto?: NestDtoInfo;
  readonly serviceCalls: readonly {
    readonly serviceName: string;
    readonly serviceFile?: string;
    readonly methodName: string;
    readonly line: number;
    readonly column: number;
    readonly provenance: NestProvenance;
  }[];
  readonly evidence: readonly string[];
  readonly unresolvedReason?: string;
}

export interface NestControllerInfo {
  readonly id: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly prefix: string | null;
  readonly guards: readonly string[];
  readonly authMetadata: readonly string[];
  readonly swaggerTags: readonly string[];
  readonly injectedDependencies: readonly {
    readonly paramName: string;
    readonly serviceName: string;
    readonly token?: string;
    readonly declaredBy: 'constructor-type' | 'inject-decorator';
    readonly serviceFile?: string;
  }[];
}

export interface NestServiceInfo {
  readonly id: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly injectable: boolean;
  readonly methods: readonly string[];
  readonly injectedDependencies: readonly {
    readonly paramName: string;
    readonly serviceName: string;
    readonly token?: string;
    readonly serviceFile?: string;
  }[];
  readonly dtoDependencies: readonly string[];
}

export interface NestModuleInfo {
  readonly id: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly imports: readonly string[];
  readonly controllers: readonly string[];
  readonly providers: readonly string[];
  readonly exports: readonly string[];
}

export interface NestDiagnostic {
  readonly severity: 'info' | 'warning' | 'error';
  readonly code: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly provenance: NestProvenance;
  readonly evidence: readonly string[];
}

export interface NestAnalysisResult {
  readonly filesScanned: readonly string[];
  readonly globalPrefix: string | null;
  readonly globalPrefixFile?: string;
  readonly modules: readonly NestModuleInfo[];
  readonly controllers: readonly NestControllerInfo[];
  readonly services: readonly NestServiceInfo[];
  readonly dtos: readonly NestDtoInfo[];
  readonly endpoints: readonly NestEndpoint[];
  readonly diagnostics: readonly NestDiagnostic[];
  readonly fileHashes: Readonly<Record<string, string>>;
}

export interface AnalyzeNestOptions {
  readonly projectRoot: string;
  readonly backendRoot: string;
  readonly tsconfigPath?: string;
  readonly include?: readonly string[];
  readonly exclude?: readonly string[];
}

const HTTP_METHOD_DECORATORS: Readonly<Record<string, string>> = {
  Get: 'GET',
  Post: 'POST',
  Put: 'PUT',
  Patch: 'PATCH',
  Delete: 'DELETE',
  Head: 'HEAD',
  Options: 'OPTIONS',
};

const VALIDATION_DECORATORS = new Set([
  'IsString',
  'IsNumber',
  'IsInt',
  'IsBoolean',
  'IsArray',
  'IsEnum',
  'IsOptional',
  'IsNotEmpty',
  'IsEmail',
  'IsUUID',
  'IsDateString',
  'IsObject',
  'ValidateNested',
  'Min',
  'Max',
  'MinLength',
  'MaxLength',
  'ArrayNotEmpty',
]);

const SWAGGER_RESPONSE_DECORATORS = new Set([
  'ApiOkResponse',
  'ApiCreatedResponse',
  'ApiAcceptedResponse',
  'ApiResponse',
]);

/**
 * Deterministically analyzes a NestJS TypeScript backend strictly via ts-morph AST.
 * Does not execute code, start NestJS, evaluate dynamic expressions, or emit files.
 */
export function analyzeNestJsBackend(options: AnalyzeNestOptions): NestAnalysisResult {
  const analyzeOpts: AnalyzeOptions = {
    projectRoot: options.projectRoot,
    frontendRoot: options.backendRoot,
    ...(options.tsconfigPath ? { tsconfigPath: options.tsconfigPath } : {}),
    ...(options.include ? { include: [...options.include] } : {}),
    ...(options.exclude ? { exclude: [...options.exclude] } : {}),
  };
  const { project, files, fileHashesByPath } = openFrontendProject(analyzeOpts);
  const projectRoot = path.resolve(options.projectRoot);

  const fileHashes: Record<string, string> = {};
  const filesScanned: string[] = [];
  for (const file of files) {
    const rel = relativePosix(projectRoot, file);
    filesScanned.push(rel);
    const hash = fileHashesByPath.get(path.resolve(file));
    if (hash) fileHashes[rel] = hash;
  }
  filesScanned.sort((a, b) => a.localeCompare(b));

  const diagnostics: NestDiagnostic[] = [];
  const modules: NestModuleInfo[] = [];
  const controllers: NestControllerInfo[] = [];
  const services: NestServiceInfo[] = [];
  const endpoints: NestEndpoint[] = [];

  // Index declarations by name for cross-file resolution inside scanned backend files.
  const classIndex = new Map<string, { decl: ClassDeclaration; file: string }>();
  const interfaceIndex = new Map<string, { decl: InterfaceDeclaration; file: string }>();
  const typeAliasIndex = new Map<string, { decl: TypeAliasDeclaration; file: string }>();
  const enumIndex = new Map<string, readonly (string | number)[]>();

  const sourceFiles = project
    .getSourceFiles()
    .filter((sf) => files.some((f) => path.resolve(f) === path.resolve(sf.getFilePath())))
    .sort((a, b) =>
      relativePosix(projectRoot, a.getFilePath()).localeCompare(
        relativePosix(projectRoot, b.getFilePath()),
      ),
    );

  // Detect optional static `app.setGlobalPrefix('api')`
  let globalPrefix: string | null = null;
  let globalPrefixFile: string | undefined;

  for (const sf of sourceFiles) {
    const rel = relativePosix(projectRoot, sf.getFilePath());
    for (const cls of sf.getClasses()) {
      const name = cls.getName();
      if (name && !classIndex.has(name)) classIndex.set(name, { decl: cls, file: rel });
    }
    for (const iface of sf.getInterfaces()) {
      const name = iface.getName();
      if (!interfaceIndex.has(name)) interfaceIndex.set(name, { decl: iface, file: rel });
    }
    for (const alias of sf.getTypeAliases()) {
      const name = alias.getName();
      if (!typeAliasIndex.has(name)) typeAliasIndex.set(name, { decl: alias, file: rel });
    }
    for (const en of sf.getEnums()) {
      const vals: (string | number)[] = [];
      for (const m of en.getMembers()) {
        const val = m.getValue();
        if (typeof val === 'string' || typeof val === 'number') vals.push(val);
      }
      if (vals.length > 0) enumIndex.set(en.getName(), vals);
    }
    if (globalPrefix === null) {
      const detected = findGlobalPrefix(sf);
      if (detected.kind === 'static') {
        globalPrefix = detected.value;
        globalPrefixFile = rel;
      } else if (detected.kind === 'dynamic') {
        diagnostics.push({
          severity: 'warning',
          code: 'NEST_DYNAMIC_GLOBAL_PREFIX',
          file: rel,
          line: detected.line,
          column: detected.column,
          message: 'app.setGlobalPrefix(...) uses a dynamic expression and was not evaluated.',
          provenance: 'unresolved',
          evidence: [`setGlobalPrefix ${rel}:${detected.line}:${detected.column}`],
        });
      }
    }
  }

  const dtoCache = new Map<string, NestDtoInfo>();

  // Pass 1: modules and services
  for (const sf of sourceFiles) {
    const rel = relativePosix(projectRoot, sf.getFilePath());
    for (const cls of sf.getClasses()) {
      const className = cls.getName();
      if (!className) continue;
      const pos = lineCol(sf, cls.getStart());

      const moduleDec = findDecorator(cls, 'Module');
      if (moduleDec) {
        const mod = extractModule(moduleDec, className, rel, pos.line, pos.column, diagnostics);
        modules.push(mod);
      }

      const injectableDec = findDecorator(cls, 'Injectable');
      const controllerDec = findDecorator(cls, 'Controller');
      if (injectableDec && !controllerDec) {
        const injectedDependencies = extractConstructorDeps(cls, classIndex, diagnostics, rel);
        const dtoDependencies = extractServiceDtoDeps(cls, classIndex, interfaceIndex, typeAliasIndex);
        services.push({
          id: `nestjs:service:${rel}:${className}`,
          name: className,
          file: rel,
          line: pos.line,
          column: pos.column,
          injectable: true,
          methods: cls
            .getMethods()
            .map((m) => m.getName())
            .sort((a, b) => a.localeCompare(b)),
          injectedDependencies,
          dtoDependencies,
        });
      }
    }
  }

  const serviceByName = new Map(services.map((s) => [s.name, s]));

  // Pass 2: controllers & endpoints
  for (const sf of sourceFiles) {
    const rel = relativePosix(projectRoot, sf.getFilePath());
    for (const cls of sf.getClasses()) {
      const controllerDec = findDecorator(cls, 'Controller');
      if (!controllerDec) continue;
      const className = cls.getName() ?? 'AnonymousController';
      const pos = lineCol(sf, cls.getStart());

      const prefixRes = extractControllerPrefix(controllerDec);
      if (prefixRes.kind === 'dynamic') {
        diagnostics.push({
          severity: 'warning',
          code: 'NEST_DYNAMIC_CONTROLLER_PREFIX',
          file: rel,
          line: pos.line,
          column: pos.column,
          message: `@Controller(...) on ${className} uses a dynamic expression and was not evaluated.`,
          provenance: 'unresolved',
          evidence: [`@Controller ${rel}:${pos.line}:${pos.column}`],
        });
      }

      const classGuards = extractGuards(cls.getDecorators());
      const classAuth = extractAuthMetadata(cls.getDecorators());
      const classTags = extractApiTags(cls.getDecorators());
      const injectedDependencies = extractConstructorDeps(cls, classIndex, diagnostics, rel);

      const paramToService = new Map<string, { serviceName: string; serviceFile?: string }>();
      for (const dep of injectedDependencies) {
        paramToService.set(dep.paramName, {
          serviceName: dep.serviceName,
          ...(dep.serviceFile ? { serviceFile: dep.serviceFile } : {}),
        });
      }

      controllers.push({
        id: `nestjs:controller:${rel}:${className}`,
        name: className,
        file: rel,
        line: pos.line,
        column: pos.column,
        prefix: prefixRes.kind === 'static' ? prefixRes.value : null,
        guards: classGuards,
        authMetadata: classAuth,
        swaggerTags: classTags,
        injectedDependencies,
      });

      for (const method of cls.getMethods()) {
        const mPos = lineCol(sf, method.getStart());
        const methodDecs = method.getDecorators();

        const allDec = methodDecs.find((d) => d.getName() === 'All');
        if (allDec) {
          diagnostics.push({
            severity: 'warning',
            code: 'NEST_UNSUPPORTED_ALL_DECORATOR',
            file: rel,
            line: mPos.line,
            column: mPos.column,
            message: `@All() on ${className}.${method.getName()} matches arbitrary HTTP methods and is treated as unresolved.`,
            provenance: 'unresolved',
            evidence: [`@All ${rel}:${mPos.line}:${mPos.column}`],
          });
          endpoints.push({
            id: `backend:endpoint:nestjs:${rel}:${className}.${method.getName()}`,
            controllerName: className,
            handlerName: method.getName(),
            file: rel,
            line: mPos.line,
            column: mPos.column,
            httpMethod: null,
            rawPath: null,
            canonicalPath: null,
            provenance: 'unresolved',
            confidence: 'low',
            routeParams: [],
            guards: dedupeSorted([...classGuards, ...extractGuards(methodDecs)]),
            authMetadata: dedupeSorted([...classAuth, ...extractAuthMetadata(methodDecs)]),
            swaggerTags: dedupeSorted([...classTags, ...extractApiTags(methodDecs)]),
            serviceCalls: extractServiceCalls(method, paramToService, serviceByName, sf),
            evidence: [`@All() ${rel}:${mPos.line}:${mPos.column}`],
            unresolvedReason: '@All() decorator matches multiple HTTP methods.',
          });
          continue;
        }

        const httpDec = methodDecs.find((d) => d.getName() in HTTP_METHOD_DECORATORS);
        if (!httpDec) continue;

        const httpMethod = HTTP_METHOD_DECORATORS[httpDec.getName()]!;
        const methodPathRes = extractSinglePathArg(httpDec);
        const guards = dedupeSorted([...classGuards, ...extractGuards(methodDecs)]);
        const authMetadata = dedupeSorted([...classAuth, ...extractAuthMetadata(methodDecs)]);
        const swaggerTags = dedupeSorted([...classTags, ...extractApiTags(methodDecs)]);
        const swaggerOperationSummary = extractApiOperationSummary(methodDecs);
        const serviceCalls = extractServiceCalls(method, paramToService, serviceByName, sf);

        const evidence: string[] = [
          `@${httpDec.getName()} ${rel}:${mPos.line}:${mPos.column}`,
          `controller ${className}`,
        ];
        if (globalPrefix) {
          evidence.push(`globalPrefix "${globalPrefix}" (${globalPrefixFile ?? 'inferred'})`);
        }

        let rawPath: string | null = null;
        let canonicalPath: string | null = null;
        let provenance: NestProvenance = globalPrefix ? 'inferred' : 'observed';
        let confidence: 'high' | 'medium' | 'low' = 'high';
        let unresolvedReason: string | undefined;

        if (prefixRes.kind === 'dynamic' || methodPathRes.kind === 'dynamic') {
          provenance = 'unresolved';
          confidence = 'low';
          unresolvedReason =
            prefixRes.kind === 'dynamic'
              ? `Controller @Controller(...) prefix on ${className} is dynamic.`
              : `Method @${httpDec.getName()}(...) path on ${className}.${method.getName()} is dynamic.`;
          diagnostics.push({
            severity: 'warning',
            code: 'NEST_DYNAMIC_ROUTE_DECORATOR',
            file: rel,
            line: mPos.line,
            column: mPos.column,
            message: `${unresolvedReason} Route was not guessed.`,
            provenance: 'unresolved',
            evidence: [`@${httpDec.getName()} ${rel}:${mPos.line}:${mPos.column}`],
          });
        } else {
          rawPath = joinNestPaths(globalPrefix, prefixRes.value, methodPathRes.value);
          canonicalPath = canonicalizeNestPath(rawPath);
          if (prefixRes.kind === 'multi') {
            provenance = 'ambiguous';
            confidence = 'medium';
            evidence.push(`multiple controller prefixes: ${prefixRes.all.join(', ')}`);
          }
        }

        const routeParams = extractRouteParams(method, canonicalPath);
        const requestBodyDto = extractParamDto(
          method,
          'Body',
          'request-body',
          rel,
          sf,
          classIndex,
          interfaceIndex,
          typeAliasIndex,
          enumIndex,
          dtoCache,
          diagnostics,
        );
        const queryDto = extractParamDto(
          method,
          'Query',
          'query',
          rel,
          sf,
          classIndex,
          interfaceIndex,
          typeAliasIndex,
          enumIndex,
          dtoCache,
          diagnostics,
        );
        const responseDto = extractResponseDto(
          method,
          methodDecs,
          rel,
          sf,
          classIndex,
          interfaceIndex,
          typeAliasIndex,
          enumIndex,
          dtoCache,
        );

        endpoints.push({
          id: `backend:endpoint:nestjs:${rel}:${className}.${method.getName()}`,
          controllerName: className,
          handlerName: method.getName(),
          file: rel,
          line: mPos.line,
          column: mPos.column,
          httpMethod,
          rawPath,
          canonicalPath,
          provenance,
          confidence,
          routeParams,
          guards,
          authMetadata,
          swaggerTags,
          ...(swaggerOperationSummary ? { swaggerOperationSummary } : {}),
          ...(requestBodyDto ? { requestBodyDto } : {}),
          ...(queryDto ? { queryDto } : {}),
          ...(responseDto ? { responseDto } : {}),
          serviceCalls,
          evidence,
          ...(unresolvedReason ? { unresolvedReason } : {}),
        });
      }
    }
  }

  return {
    filesScanned,
    globalPrefix,
    ...(globalPrefixFile ? { globalPrefixFile } : {}),
    modules: modules.sort((a, b) => a.id.localeCompare(b.id)),
    controllers: controllers.sort((a, b) => a.id.localeCompare(b.id)),
    services: services.sort((a, b) => a.id.localeCompare(b.id)),
    dtos: [...dtoCache.values()].sort(
      (a, b) => a.file.localeCompare(b.file) || a.name.localeCompare(b.name) || a.role.localeCompare(b.role),
    ),
    endpoints: endpoints.sort((a, b) => a.id.localeCompare(b.id)),
    diagnostics: diagnostics.sort(
      (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.code.localeCompare(b.code),
    ),
    fileHashes,
  };
}

function lineCol(sf: SourceFile, pos: number): { line: number; column: number } {
  const lc = sf.getLineAndColumnAtPos(pos);
  return { line: lc.line, column: lc.column };
}

function findDecorator(cls: ClassDeclaration, name: string): Decorator | undefined {
  return cls.getDecorators().find((d) => d.getName() === name);
}

function readStaticString(expr: Expression | undefined): string | null {
  if (!expr) return null;
  if (Node.isStringLiteral(expr) || Node.isNoSubstitutionTemplateLiteral(expr)) {
    return expr.getLiteralValue();
  }
  if (Node.isIdentifier(expr)) {
    const defs = expr.getDefinitions();
    const defNode = defs[0]?.getDeclarationNode();
    if (defNode && Node.isVariableDeclaration(defNode)) {
      const init = defNode.getInitializer();
      if (init && (Node.isStringLiteral(init) || Node.isNoSubstitutionTemplateLiteral(init))) {
        return init.getLiteralValue();
      }
    }
  }
  return null;
}

function findGlobalPrefix(
  sf: SourceFile,
): { kind: 'none' } | { kind: 'static'; value: string } | { kind: 'dynamic'; line: number; column: number } {
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const expr = call.getExpression();
    if (!Node.isPropertyAccessExpression(expr)) continue;
    if (expr.getName() !== 'setGlobalPrefix') continue;
    const arg = call.getArguments()[0];
    if (!arg || !Node.isExpression(arg)) continue;
    const val = readStaticString(arg);
    if (val !== null) return { kind: 'static', value: val };
    const pos = lineCol(sf, call.getStart());
    return { kind: 'dynamic', line: pos.line, column: pos.column };
  }
  return { kind: 'none' };
}

function extractControllerPrefix(
  dec: Decorator,
):
  | { kind: 'static'; value: string }
  | { kind: 'multi'; value: string; all: string[] }
  | { kind: 'dynamic' } {
  const args = dec.getArguments();
  if (args.length === 0) return { kind: 'static', value: '' };
  const arg = args[0];
  if (!arg || !Node.isExpression(arg)) return { kind: 'dynamic' };
  const str = readStaticString(arg);
  if (str !== null) return { kind: 'static', value: str };
  if (Node.isArrayLiteralExpression(arg)) {
    const values: string[] = [];
    for (const el of arg.getElements()) {
      const s = Node.isExpression(el) ? readStaticString(el) : null;
      if (s === null) return { kind: 'dynamic' };
      values.push(s);
    }
    if (values.length === 0) return { kind: 'static', value: '' };
    if (values.length === 1) return { kind: 'static', value: values[0]! };
    return { kind: 'multi', value: values[0]!, all: values };
  }
  if (Node.isObjectLiteralExpression(arg)) {
    const pathProp = arg.getProperty('path');
    if (pathProp && Node.isPropertyAssignment(pathProp)) {
      const init = pathProp.getInitializer();
      const s = init ? readStaticString(init) : null;
      if (s !== null) return { kind: 'static', value: s };
    }
    return { kind: 'dynamic' };
  }
  return { kind: 'dynamic' };
}

function extractSinglePathArg(
  dec: Decorator,
): { kind: 'static'; value: string } | { kind: 'dynamic' } {
  const args = dec.getArguments();
  if (args.length === 0) return { kind: 'static', value: '' };
  const arg = args[0];
  if (!arg || !Node.isExpression(arg)) return { kind: 'dynamic' };
  const str = readStaticString(arg);
  if (str !== null) return { kind: 'static', value: str };
  return { kind: 'dynamic' };
}

export function joinNestPaths(...parts: readonly (string | null | undefined)[]): string {
  const segments: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    for (const seg of part.split('/')) {
      const trimmed = seg.trim();
      if (trimmed.length > 0) segments.push(trimmed);
    }
  }
  return `/${segments.join('/')}`;
}

export function canonicalizeNestPath(rawPath: string): string {
  const segments = rawPath
    .split('/')
    .filter((s) => s.length > 0)
    .map((seg) => {
      if (seg.startsWith(':')) {
        const clean = seg.slice(1).replace(/\?$/, '');
        return `{${clean}}`;
      }
      return seg;
    });
  return `/${segments.join('/')}`;
}

function extractGuards(decorators: readonly Decorator[]): string[] {
  const out: string[] = [];
  for (const d of decorators) {
    if (d.getName() !== 'UseGuards') continue;
    for (const arg of d.getArguments()) {
      out.push(arg.getText().trim());
    }
  }
  return dedupeSorted(out);
}

function extractAuthMetadata(decorators: readonly Decorator[]): string[] {
  const out: string[] = [];
  for (const d of decorators) {
    const name = d.getName();
    if (name === 'Roles' || name === 'Permissions' || name === 'Scope') {
      const vals = d
        .getArguments()
        .map((a) => (Node.isExpression(a) ? readStaticString(a) ?? a.getText().trim() : a.getText().trim()));
      out.push(`${name}(${vals.join(', ')})`);
    } else if (name === 'Public' || name === 'AllowAnonymous' || name === 'ApiBearerAuth') {
      out.push(`@${name}`);
    }
  }
  return dedupeSorted(out);
}

function extractApiTags(decorators: readonly Decorator[]): string[] {
  const out: string[] = [];
  for (const d of decorators) {
    if (d.getName() !== 'ApiTags') continue;
    for (const arg of d.getArguments()) {
      if (Node.isExpression(arg)) {
        const val = readStaticString(arg);
        if (val !== null) out.push(val);
      }
    }
  }
  return dedupeSorted(out);
}

function extractApiOperationSummary(decorators: readonly Decorator[]): string | undefined {
  const op = decorators.find((d) => d.getName() === 'ApiOperation');
  if (!op) return undefined;
  const arg = op.getArguments()[0];
  if (!arg || !Node.isObjectLiteralExpression(arg)) return undefined;
  const sum = arg.getProperty('summary');
  if (sum && Node.isPropertyAssignment(sum)) {
    const init = sum.getInitializer();
    return init ? readStaticString(init) ?? undefined : undefined;
  }
  return undefined;
}

function extractRouteParams(method: MethodDeclaration, canonicalPath: string | null): string[] {
  const params = new Set<string>();
  if (canonicalPath) {
    for (const m of canonicalPath.matchAll(/\{([^}]+)\}/g)) {
      if (m[1]) params.add(m[1]);
    }
  }
  for (const p of method.getParameters()) {
    const dec = p.getDecorators().find((d) => d.getName() === 'Param');
    if (!dec) continue;
    const arg = dec.getArguments()[0];
    const explicit = arg && Node.isExpression(arg) ? readStaticString(arg) : null;
    params.add(explicit ?? p.getName());
  }
  return [...params].sort((a, b) => a.localeCompare(b));
}

function extractConstructorDeps(
  cls: ClassDeclaration,
  classIndex: ReadonlyMap<string, { decl: ClassDeclaration; file: string }>,
  diagnostics: NestDiagnostic[],
  file: string,
): NestControllerInfo['injectedDependencies'][number][] {
  const ctor = cls.getConstructors()[0];
  if (!ctor) return [];
  const deps: NestControllerInfo['injectedDependencies'][number][] = [];
  for (const p of ctor.getParameters()) {
    const injectDec = p.getDecorators().find((d) => d.getName() === 'Inject');
    const typeNode = p.getTypeNode();
    const typeName = typeNode ? unwrapNamedType(typeNode) : undefined;
    let token: string | undefined;
    if (injectDec) {
      const arg = injectDec.getArguments()[0];
      if (arg && Node.isExpression(arg)) {
        const s = readStaticString(arg);
        token = s ?? arg.getText().trim();
        if (Node.isCallExpression(arg)) {
          const pos = lineCol(cls.getSourceFile(), arg.getStart());
          diagnostics.push({
            severity: 'warning',
            code: 'NEST_DYNAMIC_INJECT_TOKEN',
            file,
            line: pos.line,
            column: pos.column,
            message: `@Inject(...) on ${cls.getName() ?? 'class'}.${p.getName()} uses a call expression and was not evaluated.`,
            provenance: 'unresolved',
            evidence: [`@Inject ${file}:${pos.line}:${pos.column}`],
          });
        }
      }
    }
    const serviceName = typeName ?? token;
    if (!serviceName) continue;
    const match = classIndex.get(serviceName);
    deps.push({
      paramName: p.getName(),
      serviceName,
      ...(token ? { token } : {}),
      declaredBy: injectDec ? 'inject-decorator' : 'constructor-type',
      ...(match ? { serviceFile: match.file } : {}),
    });
  }
  return deps;
}

function extractServiceDtoDeps(
  cls: ClassDeclaration,
  classIndex: ReadonlyMap<string, { decl: ClassDeclaration; file: string }>,
  interfaceIndex: ReadonlyMap<string, { decl: InterfaceDeclaration; file: string }>,
  typeAliasIndex: ReadonlyMap<string, { decl: TypeAliasDeclaration; file: string }>,
): string[] {
  const names = new Set<string>();
  for (const m of cls.getMethods()) {
    for (const p of m.getParameters()) {
      const t = p.getTypeNode();
      if (t) {
        const name = unwrapNamedType(t);
        if (name && (classIndex.has(name) || interfaceIndex.has(name) || typeAliasIndex.has(name))) {
          names.add(name);
        }
      }
    }
    const ret = m.getReturnTypeNode();
    if (ret) {
      const name = unwrapNamedType(ret);
      if (name && (classIndex.has(name) || interfaceIndex.has(name) || typeAliasIndex.has(name))) {
        names.add(name);
      }
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

function extractServiceCalls(
  method: MethodDeclaration,
  paramToService: ReadonlyMap<string, { serviceName: string; serviceFile?: string }>,
  serviceByName: ReadonlyMap<string, NestServiceInfo>,
  sf: SourceFile,
): NestEndpoint['serviceCalls'][number][] {
  const calls: NestEndpoint['serviceCalls'][number][] = [];
  const seen = new Set<string>();
  for (const call of method.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const target = matchThisServiceCall(call);
    if (!target) continue;
    const dep = paramToService.get(target.propName);
    if (!dep) continue;
    const key = `${dep.serviceName}.${target.methodName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const pos = lineCol(sf, call.getStart());
    const svc = serviceByName.get(dep.serviceName);
    calls.push({
      serviceName: dep.serviceName,
      ...(svc?.file ?? dep.serviceFile ? { serviceFile: svc?.file ?? dep.serviceFile } : {}),
      methodName: target.methodName,
      line: pos.line,
      column: pos.column,
      provenance: 'observed',
    });
  }
  return calls.sort(
    (a, b) => a.serviceName.localeCompare(b.serviceName) || a.methodName.localeCompare(b.methodName),
  );
}

function matchThisServiceCall(
  call: CallExpression,
): { propName: string; methodName: string } | null {
  const expr = call.getExpression();
  if (!Node.isPropertyAccessExpression(expr)) return null;
  const inner = expr.getExpression();
  if (!Node.isPropertyAccessExpression(inner)) return null;
  if (inner.getExpression().getKind() !== SyntaxKind.ThisKeyword) return null;
  return { propName: inner.getName(), methodName: expr.getName() };
}

function extractModule(
  dec: Decorator,
  className: string,
  file: string,
  line: number,
  column: number,
  diagnostics: NestDiagnostic[],
): NestModuleInfo {
  const arg = dec.getArguments()[0];
  const imports: string[] = [];
  const controllers: string[] = [];
  const providers: string[] = [];
  const exportsList: string[] = [];

  if (arg && Node.isObjectLiteralExpression(arg)) {
    const readArrayNames = (propName: string, target: string[]): void => {
      const prop = arg.getProperty(propName);
      if (!prop || !Node.isPropertyAssignment(prop)) return;
      const init = prop.getInitializer();
      if (!init || !Node.isArrayLiteralExpression(init)) return;
      for (const el of init.getElements()) {
        if (Node.isIdentifier(el)) {
          target.push(el.getText());
        } else if (Node.isObjectLiteralExpression(el)) {
          const provide = el.getProperty('provide');
          const useClass = el.getProperty('useClass');
          const useFactory = el.getProperty('useFactory');
          if (useFactory) {
            const pPos = lineCol(dec.getSourceFile(), el.getStart());
            diagnostics.push({
              severity: 'info',
              code: 'NEST_DYNAMIC_FACTORY_PROVIDER',
              file,
              line: pPos.line,
              column: pPos.column,
              message: `Dynamic useFactory provider in ${className} is recorded without evaluating factory runtime behavior.`,
              provenance: 'unresolved',
              evidence: [`@Module ${className} ${file}:${pPos.line}:${pPos.column}`],
            });
          }
          if (useClass && Node.isPropertyAssignment(useClass)) {
            target.push(useClass.getInitializer()?.getText().trim() ?? 'unknown');
          } else if (provide && Node.isPropertyAssignment(provide)) {
            target.push(provide.getInitializer()?.getText().trim() ?? 'unknown');
          }
        } else if (Node.isCallExpression(el)) {
          // e.g. TypeOrmModule.forFeature([...]) -> keep module root name
          const callExpr = el.getExpression();
          target.push(
            Node.isPropertyAccessExpression(callExpr)
              ? callExpr.getExpression().getText().trim()
              : el.getText().trim(),
          );
        }
      }
    };
    readArrayNames('imports', imports);
    readArrayNames('controllers', controllers);
    readArrayNames('providers', providers);
    readArrayNames('exports', exportsList);
  }

  return {
    id: `nestjs:module:${file}:${className}`,
    name: className,
    file,
    line,
    column,
    imports: dedupeSorted(imports),
    controllers: dedupeSorted(controllers),
    providers: dedupeSorted(providers),
    exports: dedupeSorted(exportsList),
  };
}

function extractParamDto(
  method: MethodDeclaration,
  decoratorName: 'Body' | 'Query',
  role: 'request-body' | 'query',
  controllerFile: string,
  sf: SourceFile,
  classIndex: ReadonlyMap<string, { decl: ClassDeclaration; file: string }>,
  interfaceIndex: ReadonlyMap<string, { decl: InterfaceDeclaration; file: string }>,
  typeAliasIndex: ReadonlyMap<string, { decl: TypeAliasDeclaration; file: string }>,
  enumIndex: ReadonlyMap<string, readonly (string | number)[]>,
  dtoCache: Map<string, NestDtoInfo>,
  diagnostics: NestDiagnostic[],
): NestDtoInfo | undefined {
  for (const p of method.getParameters()) {
    const dec = p.getDecorators().find((d) => d.getName() === decoratorName);
    if (!dec) continue;
    // Skip single-field `@Query('page')` or `@Body('name')` when extracting whole DTO
    if (dec.getArguments().length > 0 && decoratorName === 'Query') continue;
    const typeNode = p.getTypeNode();
    if (!typeNode) {
      const pos = lineCol(sf, p.getStart());
      diagnostics.push({
        severity: 'warning',
        code: 'NEST_UNTYPED_DTO_PARAMETER',
        file: controllerFile,
        line: pos.line,
        column: pos.column,
        message: `@${decoratorName}() parameter "${p.getName()}" has no static TypeScript DTO annotation.`,
        provenance: 'unresolved',
        evidence: [`@${decoratorName} ${controllerFile}:${pos.line}:${pos.column}`],
      });
      return undefined;
    }
    const name = unwrapNamedType(typeNode);
    if (!name || name === 'any' || name === 'unknown' || name === 'Record') {
      const pos = lineCol(sf, p.getStart());
      diagnostics.push({
        severity: 'warning',
        code: 'NEST_UNTYPED_DTO_PARAMETER',
        file: controllerFile,
        line: pos.line,
        column: pos.column,
        message: `@${decoratorName}() parameter "${p.getName()}" uses non-specific type "${typeNode.getText()}".`,
        provenance: 'unresolved',
        evidence: [`@${decoratorName} ${controllerFile}:${pos.line}:${pos.column}`],
      });
      return undefined;
    }
    return resolveDtoInfo(
      name,
      role,
      'type-annotation',
      controllerFile,
      lineCol(sf, p.getStart()),
      classIndex,
      interfaceIndex,
      typeAliasIndex,
      enumIndex,
      dtoCache,
    );
  }
  return undefined;
}

function extractResponseDto(
  method: MethodDeclaration,
  methodDecs: readonly Decorator[],
  controllerFile: string,
  sf: SourceFile,
  classIndex: ReadonlyMap<string, { decl: ClassDeclaration; file: string }>,
  interfaceIndex: ReadonlyMap<string, { decl: InterfaceDeclaration; file: string }>,
  typeAliasIndex: ReadonlyMap<string, { decl: TypeAliasDeclaration; file: string }>,
  enumIndex: ReadonlyMap<string, readonly (string | number)[]>,
  dtoCache: Map<string, NestDtoInfo>,
): NestDtoInfo | undefined {
  // Prefer explicit Swagger response decorator if present
  for (const dec of methodDecs) {
    if (!SWAGGER_RESPONSE_DECORATORS.has(dec.getName())) continue;
    const arg = dec.getArguments()[0];
    if (!arg || !Node.isObjectLiteralExpression(arg)) continue;
    const typeProp = arg.getProperty('type');
    if (typeProp && Node.isPropertyAssignment(typeProp)) {
      const init = typeProp.getInitializer();
      if (!init) continue;
      let rawName: string | undefined;
      if (Node.isIdentifier(init)) {
        rawName = init.getText();
      } else if (Node.isArrayLiteralExpression(init) && init.getElements()[0]) {
        rawName = init.getElements()[0]!.getText().trim();
      }
      if (rawName) {
        return resolveDtoInfo(
          rawName,
          'response',
          'swagger-decorator',
          controllerFile,
          lineCol(sf, dec.getStart()),
          classIndex,
          interfaceIndex,
          typeAliasIndex,
          enumIndex,
          dtoCache,
        );
      }
    }
  }

  // Fall back to explicit TypeScript return type annotation
  const ret = method.getReturnTypeNode();
  if (!ret) return undefined;
  const name = unwrapNamedType(ret);
  if (!name || ['void', 'any', 'unknown', 'string', 'number', 'boolean', 'Promise'].includes(name)) {
    return undefined;
  }
  return resolveDtoInfo(
    name,
    'response',
    'type-annotation',
    controllerFile,
    lineCol(sf, ret.getStart()),
    classIndex,
    interfaceIndex,
    typeAliasIndex,
    enumIndex,
    dtoCache,
  );
}

function resolveDtoInfo(
  name: string,
  role: 'request-body' | 'query' | 'response',
  declaredBy: 'type-annotation' | 'swagger-decorator' | 'inferred',
  fallbackFile: string,
  fallbackPos: { line: number; column: number },
  classIndex: ReadonlyMap<string, { decl: ClassDeclaration; file: string }>,
  interfaceIndex: ReadonlyMap<string, { decl: InterfaceDeclaration; file: string }>,
  typeAliasIndex: ReadonlyMap<string, { decl: TypeAliasDeclaration; file: string }>,
  enumIndex: ReadonlyMap<string, readonly (string | number)[]>,
  dtoCache: Map<string, NestDtoInfo>,
): NestDtoInfo {
  const cacheKey = `${role}:${name}`;
  const existing = dtoCache.get(cacheKey);
  if (existing) return existing;

  const clsEntry = classIndex.get(name);
  if (clsEntry) {
    const pos = lineCol(clsEntry.decl.getSourceFile(), clsEntry.decl.getStart());
    const fields = extractClassDtoFields(clsEntry.decl, enumIndex);
    const dto: NestDtoInfo = {
      name,
      role,
      file: clsEntry.file,
      line: pos.line,
      column: pos.column,
      declaredBy,
      fields,
    };
    dtoCache.set(cacheKey, dto);
    return dto;
  }

  const ifaceEntry = interfaceIndex.get(name);
  if (ifaceEntry) {
    const pos = lineCol(ifaceEntry.decl.getSourceFile(), ifaceEntry.decl.getStart());
    const fields: NestDtoField[] = ifaceEntry.decl.getProperties().map((prop) => {
      const tNode = prop.getTypeNode();
      const classified = classifyTypeNode(tNode, enumIndex);
      return {
        name: prop.getName(),
        typeText: tNode?.getText().trim() ?? 'unknown',
        kind: classified.kind,
        required: !prop.hasQuestionToken(),
        nullable: classified.nullable,
        ...(classified.enumValues ? { enumValues: classified.enumValues } : {}),
        validationDecorators: [],
        swaggerDeclared: false,
      };
    });
    const dto: NestDtoInfo = {
      name,
      role,
      file: ifaceEntry.file,
      line: pos.line,
      column: pos.column,
      declaredBy,
      fields,
    };
    dtoCache.set(cacheKey, dto);
    return dto;
  }

  const aliasEntry = typeAliasIndex.get(name);
  if (aliasEntry) {
    const pos = lineCol(aliasEntry.decl.getSourceFile(), aliasEntry.decl.getStart());
    const tNode = aliasEntry.decl.getTypeNode();
    const fields: NestDtoField[] = [];
    if (Node.isTypeLiteral(tNode)) {
      for (const prop of tNode.getProperties()) {
        const pt = prop.getTypeNode();
        const classified = classifyTypeNode(pt, enumIndex);
        fields.push({
          name: prop.getName(),
          typeText: pt?.getText().trim() ?? 'unknown',
          kind: classified.kind,
          required: !prop.hasQuestionToken(),
          nullable: classified.nullable,
          ...(classified.enumValues ? { enumValues: classified.enumValues } : {}),
          validationDecorators: [],
          swaggerDeclared: false,
        });
      }
    }
    const dto: NestDtoInfo = {
      name,
      role,
      file: aliasEntry.file,
      line: pos.line,
      column: pos.column,
      declaredBy,
      fields,
      ...(fields.length === 0 ? { unresolvedReason: 'Type alias does not resolve to an inline object literal.' } : {}),
    };
    dtoCache.set(cacheKey, dto);
    return dto;
  }

  const unresolved: NestDtoInfo = {
    name,
    role,
    file: fallbackFile,
    line: fallbackPos.line,
    column: fallbackPos.column,
    declaredBy,
    fields: [],
    unresolvedReason: `DTO "${name}" declaration was not found inside scanned backend files.`,
  };
  dtoCache.set(cacheKey, unresolved);
  return unresolved;
}

function extractClassDtoFields(
  cls: ClassDeclaration,
  enumIndex: ReadonlyMap<string, readonly (string | number)[]>,
): NestDtoField[] {
  const fields: NestDtoField[] = [];
  for (const prop of cls.getProperties()) {
    const decs = prop.getDecorators();
    const validationDecorators: string[] = [];
    let hasIsOptional = false;
    let swaggerDeclared = false;
    let swaggerOptional = false;
    let decoratorEnumValues: (string | number | boolean)[] | undefined;

    for (const d of decs) {
      const dName = d.getName();
      if (VALIDATION_DECORATORS.has(dName)) {
        validationDecorators.push(dName);
        if (dName === 'IsOptional') hasIsOptional = true;
        if (dName === 'IsEnum') {
          const arg = d.getArguments()[0];
          if (arg && Node.isIdentifier(arg)) {
            const found = enumIndex.get(arg.getText());
            if (found) decoratorEnumValues = [...found];
          } else if (arg && Node.isArrayLiteralExpression(arg)) {
            const vals = arg
              .getElements()
              .map((el) => (Node.isExpression(el) ? readStaticString(el) : null))
              .filter((v): v is string => v !== null);
            if (vals.length > 0) decoratorEnumValues = vals;
          }
        }
      } else if (dName === 'ApiProperty' || dName === 'ApiPropertyOptional') {
        swaggerDeclared = true;
        if (dName === 'ApiPropertyOptional') swaggerOptional = true;
        const arg = d.getArguments()[0];
        if (arg && Node.isObjectLiteralExpression(arg)) {
          const reqProp = arg.getProperty('required');
          if (reqProp && Node.isPropertyAssignment(reqProp) && reqProp.getInitializer()?.getText() === 'false') {
            swaggerOptional = true;
          }
        }
      }
    }

    const tNode = prop.getTypeNode();
    const classified = classifyTypeNode(tNode, enumIndex);
    const enumValues = decoratorEnumValues ?? classified.enumValues;
    const kind = enumValues && enumValues.length > 0 ? 'enum' : classified.kind;

    fields.push({
      name: prop.getName(),
      typeText: tNode?.getText().trim() ?? 'unknown',
      kind,
      required: !prop.hasQuestionToken() && !hasIsOptional && !swaggerOptional,
      nullable: classified.nullable,
      ...(enumValues ? { enumValues } : {}),
      validationDecorators: dedupeSorted(validationDecorators),
      swaggerDeclared,
    });
  }
  return fields;
}

function classifyTypeNode(
  node: TypeNode | undefined,
  enumIndex: ReadonlyMap<string, readonly (string | number)[]>,
): {
  kind: NestDtoField['kind'];
  nullable: boolean;
  enumValues?: readonly (string | number | boolean)[];
} {
  if (!node) return { kind: 'unknown', nullable: false };
  if (Node.isParenthesizedTypeNode(node)) return classifyTypeNode(node.getTypeNode(), enumIndex);
  if (Node.isUnionTypeNode(node)) {
    let nullable = false;
    const nonNull: TypeNode[] = [];
    for (const t of node.getTypeNodes()) {
      const txt = t.getText().trim();
      if (txt === 'null' || txt === 'undefined') {
        nullable = true;
      } else {
        nonNull.push(t);
      }
    }
    if (nonNull.length === 1) {
      const inner = classifyTypeNode(nonNull[0], enumIndex);
      return { ...inner, nullable: nullable || inner.nullable };
    }
    const literals: (string | number | boolean)[] = [];
    let allLiterals = nonNull.length > 0;
    for (const t of nonNull) {
      if (Node.isLiteralTypeNode(t)) {
        const lit = t.getLiteral();
        if (Node.isStringLiteral(lit)) literals.push(lit.getLiteralValue());
        else if (Node.isNumericLiteral(lit)) literals.push(Number(lit.getLiteralValue()));
        else if (lit.getKind() === SyntaxKind.TrueKeyword) literals.push(true);
        else if (lit.getKind() === SyntaxKind.FalseKeyword) literals.push(false);
        else allLiterals = false;
      } else {
        allLiterals = false;
      }
    }
    if (allLiterals && literals.length > 0) {
      return { kind: 'enum', nullable, enumValues: literals };
    }
    return { kind: 'unknown', nullable };
  }
  if (Node.isArrayTypeNode(node)) return { kind: 'array', nullable: false };
  if (Node.isTypeLiteral(node)) return { kind: 'object', nullable: false };
  const text = node.getText().trim();
  if (text === 'string') return { kind: 'string', nullable: false };
  if (text === 'number') return { kind: 'number', nullable: false };
  if (text === 'boolean') return { kind: 'boolean', nullable: false };
  if (text === 'Date') return { kind: 'string', nullable: false };
  if (Node.isTypeReference(node)) {
    const refName = node.getTypeName().getText().trim();
    if (refName === 'Array' || refName === 'ReadonlyArray') return { kind: 'array', nullable: false };
    const enumVals = enumIndex.get(refName);
    if (enumVals) return { kind: 'enum', nullable: false, enumValues: enumVals };
    if (refName !== 'any' && refName !== 'unknown') return { kind: 'object', nullable: false };
  }
  return { kind: 'unknown', nullable: false };
}

function unwrapNamedType(node: TypeNode): string | undefined {
  if (Node.isParenthesizedTypeNode(node)) return unwrapNamedType(node.getTypeNode());
  if (Node.isArrayTypeNode(node)) return unwrapNamedType(node.getElementTypeNode());
  if (Node.isUnionTypeNode(node)) {
    const nonNull = node
      .getTypeNodes()
      .filter((t) => t.getText().trim() !== 'null' && t.getText().trim() !== 'undefined');
    return nonNull.length === 1 ? unwrapNamedType(nonNull[0]!) : undefined;
  }
  if (Node.isTypeReference(node)) {
    const name = node.getTypeName().getText().trim();
    if (name === 'Promise' || name === 'Observable' || name === 'Array' || name === 'ReadonlyArray') {
      const arg = node.getTypeArguments()[0];
      return arg ? unwrapNamedType(arg) : undefined;
    }
    return name;
  }
  return undefined;
}

function dedupeSorted(items: readonly string[]): string[] {
  return [...new Set(items.filter((i) => i.length > 0))].sort((a, b) => a.localeCompare(b));
}
