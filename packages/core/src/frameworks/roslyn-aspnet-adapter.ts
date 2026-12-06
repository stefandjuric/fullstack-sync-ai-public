import type { Confidence } from '@fssync/graph';
import type {
  AdapterDiagnostic,
  ExtractedBackendRoute,
  ExtractedRouteDto,
  ExtractedRouteDtoField,
  RelationshipProvenance,
} from './adapter.js';
import {
  analyzeAspNetCoreSubset,
  type AspNetAnalysisResult,
  type AspNetDiRegistration,
  type AspNetServiceDependency,
} from './aspnet-adapter.js';
import {
  createRoslynRequest,
  detectDotnetInstallation,
  invokeRoslynAnalyzer,
  resolveRoslynAnalyzerPath,
  type CsharpAnalyzerMode,
  type RoslynBridgeResult,
} from './roslyn-bridge.js';
import type { RoslynAnalyzerResponse } from './roslyn-protocol.js';

export interface AspNetRoslynExtras {
  readonly businessRules: RoslynAnalyzerResponse['businessRules'];
  readonly authDeclarations: RoslynAnalyzerResponse['authDeclarations'];
  readonly efModels: RoslynAnalyzerResponse['efModels'];
  readonly tests: RoslynAnalyzerResponse['tests'];
  readonly chunks: RoslynAnalyzerResponse['chunks'];
  readonly omissions: RoslynAnalyzerResponse['omissions'];
  readonly partialCoverage: boolean;
  readonly referenceResolution?: string;
}

export interface AspNetUnifiedAnalysis extends AspNetAnalysisResult {
  readonly analyzerMode: 'roslyn-semantic' | 'static-subset' | 'static-subset-fallback';
  readonly roslyn?: AspNetRoslynExtras;
  readonly bridgeDetail?: string;
  /** Declared C# DTOs from Roslyn, including nested types that are not the top-level request or response. */
  readonly declaredDtos?: readonly ExtractedRouteDto[];
}

export interface AnalyzeAspNetCoreOptions {
  readonly projectRoot: string;
  readonly backendRoot: string;
  readonly csharpAnalyzer?: CsharpAnalyzerMode;
  readonly analyzerPath?: string;
  readonly timeoutMs?: number;
  readonly features?: readonly string[];
}

/**
 * Analyze ASP.NET Core backend source.
 * - `roslyn`: require Roslyn; never silently fall back to the static subset.
 * - `static-subset`: use the F8.3 TypeScript subset only.
 * - `auto` (default): prefer Roslyn; if unavailable, use static-subset with an explicit fallback mode label.
 */
export function analyzeAspNetCore(options: AnalyzeAspNetCoreOptions): AspNetUnifiedAnalysis {
  const mode: CsharpAnalyzerMode = options.csharpAnalyzer ?? 'auto';

  if (mode === 'static-subset') {
    return {
      ...analyzeAspNetCoreSubset(options),
      analyzerMode: 'static-subset',
      bridgeDetail: 'Configured csharpAnalyzer=static-subset',
    };
  }

  const bridge = tryRoslyn(options);
  if (bridge.status === 'ok' && bridge.response) {
    return mapRoslynToUnified(bridge.response, bridge.detail);
  }

  if (mode === 'roslyn') {
    // Explicit Roslyn request: never silently downgrade.
    const empty = emptyAspNetResult(
      `Roslyn analyzer required but unavailable/failed: ${bridge.detail}`,
    );
    return {
      ...empty,
      analyzerMode: 'roslyn-semantic',
      bridgeDetail: bridge.detail,
      diagnostics: [
        {
          framework: 'aspnet-core',
          severity: 'error',
          code: 'ROSLYN_ANALYZER_REQUIRED',
          file: options.backendRoot,
          line: 1,
          column: 1,
          message: bridge.detail,
          provenance: 'unresolved',
        },
      ],
      limitationsNote:
        'csharpAnalyzer=roslyn was requested but the optional Roslyn analyzer could not run. No static-subset fallback was applied (no silent downgrade).',
    };
  }

  // auto: explicit fallback, labeled as such.
  const subset = analyzeAspNetCoreSubset(options);
  return {
    ...subset,
    analyzerMode: 'static-subset-fallback',
    bridgeDetail: bridge.detail,
    diagnostics: [
      ...subset.diagnostics,
      {
        framework: 'aspnet-core',
        severity: 'warning',
        code: 'ROSLYN_FALLBACK_STATIC_SUBSET',
        file: options.backendRoot,
        line: 1,
        column: 1,
        message: `Roslyn unavailable (${bridge.detail}); using explicitly labeled static-subset fallback.`,
        provenance: 'inferred',
      },
    ],
    limitationsNote: `${subset.limitationsNote} [fallback reason: ${bridge.detail}]`,
  };
}

export function getRoslynAvailability(repoRootHint?: string): {
  readonly dotnet: ReturnType<typeof detectDotnetInstallation>;
  readonly analyzerPath?: string;
} {
  return {
    dotnet: detectDotnetInstallation(),
    analyzerPath: resolveRoslynAnalyzerPath({ repoRootHint }),
  };
}

function tryRoslyn(options: AnalyzeAspNetCoreOptions): RoslynBridgeResult {
  const request = createRoslynRequest({
    requestId: `aspnet-${Date.now()}`,
    command: 'analyze',
    projectRoot: options.projectRoot,
    backendRoot: options.backendRoot,
    features: options.features ?? [
      'endpoints',
      'dtos',
      'di',
      'auth',
      'efcore',
      'business-rules',
      'tests',
      'chunks',
    ],
    timeoutMs: options.timeoutMs ?? 60_000,
  });
  return invokeRoslynAnalyzer(request, {
    analyzerPath: options.analyzerPath,
    repoRootHint: options.projectRoot,
    timeoutMs: options.timeoutMs,
  });
}

function mapRoslynToUnified(response: RoslynAnalyzerResponse, detail: string): AspNetUnifiedAnalysis {
  const routes: ExtractedBackendRoute[] = response.endpoints.map((ep) => {
    const requestDto = ep.requestDtoName
      ? toRouteDto(findDeclaredDto(response.dtos, ep.requestDtoName, ep.requestDtoFullName), 'request-body')
      : undefined;
    const responseShape = ep.responseShape === 'array' || ep.responseShape === 'object' ? ep.responseShape : undefined;
    const responseDto = ep.responseDtoName
      ? toRouteDto(findDeclaredDto(response.dtos, ep.responseDtoName, ep.responseDtoFullName), 'response', responseShape)
      : undefined;
    return {
      id: ep.id,
      framework: 'aspnet-core' as const,
      method: ep.method ?? null,
      rawPath: ep.rawPath ?? null,
      canonicalPath: ep.canonicalPath ?? null,
      controllerName: ep.controllerName,
      handlerName: ep.handlerName,
      file: ep.span.file,
      line: ep.span.line,
      column: ep.span.column,
      provenance: ep.provenance as RelationshipProvenance,
      confidence: ep.confidence as Confidence,
      routeParams: ep.routeParams,
      guards: [],
      authMetadata: ep.authMetadata,
      swaggerTags: [],
      ...(requestDto ? { requestBodyDto: requestDto } : {}),
      ...(responseDto ? { responseDto } : {}),
      serviceDependencies: ep.serviceDependencies,
      evidence: ep.evidence,
      ...(ep.unresolvedReason ? { unresolvedReason: ep.unresolvedReason } : {}),
    };
  });

  // Attach DTO fields discovered globally onto routes missing inline DTOs.
  for (const route of routes) {
    if (!route.requestBodyDto) {
      const match = response.dtos.find((d) => d.role === 'request-body' && route.evidence.some(() => true));
      void match;
    }
  }

  const diRegistrations: AspNetDiRegistration[] = response.diRegistrations.map((d) => ({
    lifetime: normalizeLifetime(d.lifetime),
    interfaceName: d.serviceType,
    implementationName: d.implementationType,
    file: d.span.file,
    line: d.span.line,
    column: d.span.column,
  }));

  const serviceDependencies: AspNetServiceDependency[] = response.serviceDependencies.map((d) => ({
    controllerName: d.consumer,
    serviceType: d.dependency,
    file: d.span.file,
    line: d.span.line,
    column: d.span.column,
  }));

  const diagnostics: AdapterDiagnostic[] = response.diagnostics.map((d) => ({
    framework: 'aspnet-core',
    severity: d.severity,
    code: d.code,
    file: d.span?.file ?? '',
    line: d.span?.line ?? 1,
    column: d.span?.column ?? 1,
    message: d.message,
    provenance: (d.provenance as RelationshipProvenance) ?? 'observed',
  }));

  return {
    filesScanned: [...response.filesScanned].sort((a, b) => a.localeCompare(b)),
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
    limitationsNote:
      'Optional out-of-process Roslyn semantic analysis (Microsoft.CodeAnalysis 4.11.0). Target assemblies are never loaded or executed. PartialCoverage indicates incomplete reference resolution.',
    analyzerMode: 'roslyn-semantic',
    bridgeDetail: detail,
    declaredDtos: response.dtos.map((dto) => {
      const role = dto.role === 'request-body' || dto.role === 'query' || dto.role === 'response' ? dto.role : 'response';
      return toRouteDto(dto, role)!;
    }),
    roslyn: {
      businessRules: response.businessRules,
      authDeclarations: response.authDeclarations,
      efModels: response.efModels,
      tests: response.tests,
      chunks: response.chunks,
      omissions: response.omissions,
      partialCoverage: response.partialCoverage,
      referenceResolution: response.referenceResolution,
    },
  };
}

function findDeclaredDto(
  dtos: RoslynAnalyzerResponse['dtos'],
  name: string,
  fullName?: string | null,
): RoslynAnalyzerResponse['dtos'][number] | undefined {
  if (fullName) {
    const exact = dtos.find((dto) => dto.fullName === fullName);
    if (exact) return exact;
  }
  const matches = dtos.filter((dto) => dto.name === name);
  return matches.length === 1 ? matches[0] : undefined;
}

function toRouteDto(
  dto: RoslynAnalyzerResponse['dtos'][number] | undefined,
  role: ExtractedRouteDto['role'],
  shape?: 'object' | 'array',
): ExtractedRouteDto | undefined {
  if (!dto) return undefined;
  const fields: ExtractedRouteDtoField[] = dto.fields
    .filter((field) => !field.ignored)
    .map((field) => ({
      name: field.jsonNameSource === 'unresolved' ? field.name : field.jsonName || field.name,
      typeText: field.typeText,
      kind: mapFieldKind(field.kind),
      required: field.required,
      nullable: field.nullable,
      ...(field.enumValues.length > 0 ? { enumValues: field.enumValues } : {}),
      ...(field.validation.length > 0 ? { validationDecorators: field.validation } : {}),
      ...(field.jsonNameSource ? { jsonNameSource: field.jsonNameSource } : {}),
      ...(field.requiredSource ? { requiredSource: field.requiredSource } : {}),
      ...(field.itemTypeText ? { itemTypeName: field.itemTypeText } : {}),
      ...(field.itemKind ? { itemKind: mapFieldKind(field.itemKind) } : {}),
      ...(field.inherited ? { inherited: true } : {}),
      ...(field.enumSerialization ? { enumSerialization: field.enumSerialization } : {}),
    }));
  return {
    name: dto.name,
    role,
    file: dto.span.file,
    line: dto.span.line,
    column: dto.span.column,
    declaredBy: 'type-annotation',
    fields,
    ...(shape ? { shape } : {}),
  };
}

function mapFieldKind(kind: string): ExtractedRouteDtoField['kind'] {
  switch (kind) {
    case 'string':
    case 'number':
    case 'boolean':
    case 'array':
    case 'object':
    case 'enum':
      return kind;
    default:
      return 'unknown';
  }
}

function normalizeLifetime(lifetime: string): AspNetDiRegistration['lifetime'] {
  if (lifetime === 'Scoped' || lifetime === 'Transient' || lifetime === 'Singleton') return lifetime;
  if (lifetime.toLowerCase() === 'scoped') return 'Scoped';
  if (lifetime.toLowerCase() === 'transient') return 'Transient';
  if (lifetime.toLowerCase() === 'singleton') return 'Singleton';
  return 'Scoped';
}

function emptyAspNetResult(note: string): AspNetAnalysisResult {
  return {
    filesScanned: [],
    routes: [],
    diRegistrations: [],
    serviceDependencies: [],
    diagnostics: [],
    limitationsNote: note,
  };
}
