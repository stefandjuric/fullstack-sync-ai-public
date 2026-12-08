import type { Confidence, EdgeType, GraphEdge, GraphNode, NodeType } from '@fssync/graph';

export type FrameworkId =
  | 'react'
  | 'typescript'
  | 'react-native'
  | 'nestjs'
  | 'aspnet-core'
  | 'tanstack-query';

export type SupportLevel = 'supported' | 'partial' | 'unsupported';

export type RelationshipProvenance = 'observed' | 'inferred' | 'ambiguous' | 'unresolved';

export type FrameworkLayer = 'frontend' | 'backend' | 'cache';

export interface FrameworkCapability {
  readonly id: FrameworkId;
  readonly layer: FrameworkLayer;
  readonly support: SupportLevel;
  readonly summary: string;
  readonly supportedPatterns: readonly string[];
  readonly unsupportedPatterns: readonly string[];
}

export interface AdapterDiagnostic {
  readonly framework: FrameworkId;
  readonly severity: 'info' | 'warning' | 'error';
  readonly code: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly provenance: RelationshipProvenance;
  readonly evidence?: readonly string[];
}

export interface ExtractedRouteDtoField {
  readonly name: string;
  readonly typeText: string;
  readonly kind: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'enum' | 'unknown';
  readonly required: boolean;
  readonly nullable: boolean;
  readonly enumValues?: readonly (string | number | boolean)[];
  readonly validationDecorators?: readonly string[];
  readonly swaggerDeclared?: boolean;
  readonly jsonNameSource?: 'attribute' | 'camelCase-default' | 'unresolved';
  readonly requiredSource?:
    | 'attribute'
    | 'positional-no-default'
    | 'positional-default'
    | 'non-nullable'
    | 'nullable'
    | 'unresolved';
  readonly itemTypeName?: string;
  readonly itemKind?: ExtractedRouteDtoField['kind'];
  readonly inherited?: boolean;
  readonly enumSerialization?: 'string' | 'numeric' | 'unresolved';
}

export interface ExtractedRouteDto {
  readonly name: string;
  readonly role: 'request-body' | 'query' | 'response';
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly declaredBy: 'type-annotation' | 'swagger-decorator' | 'inferred';
  readonly fields: readonly ExtractedRouteDtoField[];
  readonly unresolvedReason?: string;
  /** Present when the DTO is the success body (`object`) or the element of a generic list (`array`). */
  readonly shape?: 'object' | 'array';
}

export interface ExtractedBackendRoute {
  readonly id: string;
  readonly framework: 'nestjs' | 'aspnet-core';
  readonly method: string | null;
  readonly rawPath: string | null;
  /** Canonical OpenAPI-style path using `{param}` placeholders, e.g. `/api/orders/{id}`. */
  readonly canonicalPath: string | null;
  readonly controllerName: string;
  readonly handlerName: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly provenance: RelationshipProvenance;
  readonly confidence: Confidence;
  readonly routeParams: readonly string[];
  readonly guards: readonly string[];
  readonly authMetadata: readonly string[];
  readonly swaggerTags: readonly string[];
  readonly swaggerOperationSummary?: string;
  readonly requestBodyDto?: ExtractedRouteDto;
  readonly queryDto?: ExtractedRouteDto;
  readonly responseDto?: ExtractedRouteDto;
  readonly serviceDependencies: readonly string[];
  readonly evidence: readonly string[];
  readonly unresolvedReason?: string;
}

export interface AdapterGraphContribution {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly diagnostics: readonly AdapterDiagnostic[];
}

export interface FrameworkDetectionResult {
  readonly framework: FrameworkId;
  readonly detected: boolean;
  readonly confidence: 'confirmed' | 'likely' | 'none';
  readonly root?: string;
  readonly signals: readonly string[];
}

export interface FrameworkAnalyzerAdapter<TOptions, TResult> {
  readonly capability: FrameworkCapability;
  detect(projectRoot: string): FrameworkDetectionResult;
  analyze(options: TOptions): TResult;
}

/**
 * Canonical provenance tag embedded in `GraphEdge.evidence` so graph schema 1.1.0 stays
 * untouched while every cross-layer and framework edge carries explicit provenance.
 */
export function provenanceEvidence(
  provenance: RelationshipProvenance,
  ...details: readonly string[]
): string[] {
  return [`provenance:${provenance}`, ...details.filter((d) => d.length > 0)];
}

export function createFrameworkNode(input: {
  id: string;
  type: NodeType;
  name: string;
  filePath?: string;
  line?: number;
  column?: number;
  metadata?: GraphNode['metadata'];
}): GraphNode {
  return {
    id: input.id,
    type: input.type,
    name: input.name,
    ...(input.filePath ? { filePath: input.filePath } : {}),
    ...(input.line !== undefined && input.column !== undefined
      ? { location: { line: Math.max(1, input.line), column: Math.max(1, input.column) } }
      : {}),
    ...(input.metadata ? { metadata: input.metadata } : {}),
  };
}

export function createFrameworkEdge(input: {
  source: string;
  target: string;
  type: EdgeType;
  provenance: RelationshipProvenance;
  confidence: Confidence;
  evidence?: readonly string[];
}): GraphEdge {
  return {
    source: input.source,
    target: input.target,
    type: input.type,
    confidence: input.confidence,
    evidence: provenanceEvidence(input.provenance, ...(input.evidence ?? [])),
  };
}

export const FRAMEWORK_CAPABILITIES: readonly FrameworkCapability[] = [
  {
    id: 'react',
    layer: 'frontend',
    support: 'supported',
    summary: 'Static AST analysis of React components, hooks, JSX renders, fetch/axios API calls, and Zustand selectors.',
    supportedPatterns: [
      'fetch / window.fetch / globalThis.fetch',
      'axios / axios.create({ baseURL }) / local pass-through wrappers',
      'React components, hooks, JSX RENDERS, CALLS, USES_HOOK, ENCLOSED_BY',
      'Zustand create(...) store hooks and direct state => state.action selectors',
    ],
    unsupportedPatterns: [
      'Dynamic runtime-computed URLs or HTTP methods',
      'Non-fetch/non-axios HTTP clients (ky, got, GraphQL)',
      'Plain .js/.jsx files without TypeScript',
    ],
  },
  {
    id: 'typescript',
    layer: 'frontend',
    support: 'supported',
    summary: 'In-memory TypeScript AST + type-checker extraction with noEmit and plugins disabled.',
    supportedPatterns: [
      'Interfaces, type aliases, string-literal unions, object literals, arrays, imports',
      'Nested request/response shape validation against OpenAPI 3.x JSON',
    ],
    unsupportedPatterns: [
      'any/unknown shapes (treated as incomplete coverage, not false mismatches)',
      'Runtime reflection or compiler plugins',
    ],
  },
  {
    id: 'tanstack-query',
    layer: 'cache',
    support: 'supported',
    summary: 'Static extraction of useQuery/useMutation, query keys, key factories, prefix invalidation, setQueryData/getQueryData, and low-FP missing-invalidation warnings.',
    supportedPatterns: [
      'useQuery / useSuspenseQuery / useInfiniteQuery with static or factory queryKey and queryFn',
      'useMutation with mutationFn and onSuccess/onSettled/onMutate cache calls',
      'queryClient.invalidateQueries, setQueryData, setQueriesData, getQueryData, refetchQueries, removeQueries',
      'Query-key factory objects/functions and hierarchical prefix matching',
    ],
    unsupportedPatterns: [
      'Dynamic runtime-computed query keys (reported explicitly as dynamic/unresolved)',
      'Opaque custom cache wrappers outside static call resolution',
    ],
  },
  {
    id: 'nestjs',
    layer: 'backend',
    support: 'supported',
    summary: 'Deterministic static TypeScript analysis of NestJS controllers, routes, DTOs, validation/Swagger decorators, guards, constructor DI services, and modules.',
    supportedPatterns: [
      '@Controller / @Get / @Post / @Put / @Patch / @Delete / @Head / @Options static routes and global prefix',
      '@Param / @Body / @Query DTO extraction with class-validator and @nestjs/swagger decorators',
      'Constructor DI service injection, controller-to-service calls, @Module relationships, @UseGuards / @Roles',
      'Static route and DTO contract comparison against local OpenAPI 3.x JSON',
    ],
    unsupportedPatterns: [
      'Dynamic decorator expressions, computed route constants from function calls, @All() wildcard routing',
      'Runtime custom decorators/interceptors, dynamic useFactory DI graphs, database/ORM runtime queries',
    ],
  },
  {
    id: 'aspnet-core',
    layer: 'backend',
    support: 'partial',
    summary:
      'Primary React + ASP.NET Core stack: optional out-of-process Roslyn semantic analyzer (endpoints, DTOs, DI, auth, EF Core) when .NET SDK >= 8 and tools/csharp-analyzer are available; F8.3 static subset remains an explicitly labeled fallback. Never silently downgrades semantic claims.',
    supportedPatterns: [
      'Roslyn: ControllerBase/ApiController routes, Http* attributes, Minimal API Map*/MapGroup, TypedResults, DI registrations, DataAnnotations/System.Text.Json DTO fields, Authorize/AllowAnonymous/policies, DbContext/DbSet entities',
      'Static subset fallback: literal [Route]/[Http*] controllers, literal MapGet/Post/Put/Patch/Delete/MapGroup, [Authorize]/[AllowAnonymous], AddScoped/Transient/Singleton<I,T>()',
      'Canonical operation:METHOD /path identities with source spans and provenance',
      'Cross-layer graph links into existing @fssync/graph without a parallel dependency graph',
    ],
    unsupportedPatterns: [
      'Dynamic route expressions, factory/Scrutor DI, reflection-based registration, runtime policy evaluation as security proof',
      'Loading or executing target assemblies, MSBuild targets, package restore, source generators, or database connections',
    ],
  },
  {
    id: 'react-native',
    layer: 'frontend',
    support: 'unsupported',
    summary: 'React Native runtime/navigation/Metro conventions are not specifically supported (only plain TypeScript fetch/axios calls would parse if manually configured).',
    supportedPatterns: [],
    unsupportedPatterns: [
      'React Navigation / Expo Router screens and deep links',
      'Native modules, Metro platform file resolution (.ios.tsx / .android.tsx)',
    ],
  },
];
