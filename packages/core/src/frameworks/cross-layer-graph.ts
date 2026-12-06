import type { DependencyGraph, GraphEdge, GraphNode } from '@fssync/graph';
import type { ApiContract } from '@fssync/openapi';
import { validateAspNetAgainstContract } from './aspnet-contract.js';
import type {
  NestAnalysisResult,
  NestDtoInfo,
  StructureNode,
  TanStackQueryAnalysis,
} from '@fssync/react-analyzer';
import { pathsMatch, pathSpecificity } from '../paths.js';
import {
  createFrameworkEdge,
  createFrameworkNode,
  type AdapterDiagnostic,
} from './adapter.js';
import type { AspNetAnalysisResult } from './aspnet-adapter.js';
import type { AspNetUnifiedAnalysis } from './roslyn-aspnet-adapter.js';

export interface CrossLayerContributionSummary {
  readonly backendNodesAdded: number;
  readonly backendEdgesAdded: number;
  readonly cacheNodesAdded: number;
  readonly cacheEdgesAdded: number;
  readonly unifiedOperations: number;
  readonly diagnostics: readonly AdapterDiagnostic[];
}

function safeAddNode(graph: DependencyGraph, node: GraphNode): boolean {
  if (graph.getNode(node.id)) return false;
  graph.addNode(node);
  return true;
}

function safeAddEdge(graph: DependencyGraph, edge: GraphEdge): boolean {
  const existing = graph
    .getEdges()
    .find((e) => e.source === edge.source && e.target === edge.target && e.type === edge.type);
  if (existing) return false;
  graph.addEdge(edge);
  return true;
}

function resolveCanonicalOperation(
  method: string,
  canonicalPath: string,
  contract?: ApiContract,
): { id: string; method: string; path: string; matchedOpenApi: boolean } {
  if (contract) {
    const match = contract.operations
      .filter((op) => op.method === method && pathsMatch(op.path, canonicalPath))
      .sort((a, b) => pathSpecificity(b.path, canonicalPath) - pathSpecificity(a.path, canonicalPath))[0];
    if (match) {
      return {
        id: `operation:${match.method} ${match.path}`,
        method: match.method,
        path: match.path,
        matchedOpenApi: true,
      };
    }
  }
  return {
    id: `operation:${method} ${canonicalPath}`,
    method,
    path: canonicalPath,
    matchedOpenApi: false,
  };
}

function ensureOperationNode(
  graph: DependencyGraph,
  method: string,
  routePath: string,
): { id: string; created: boolean } {
  const id = `operation:${method} ${routePath}`;
  if (graph.getNode(id)) return { id, created: false };
  // Match exact shape used by `packages/core/src/api-graph.ts` so nodes never diverge.
  graph.addNode({
    id,
    type: 'API_OPERATION',
    name: `${method} ${routePath}`,
    metadata: { method, path: routePath },
  });
  return { id, created: true };
}

function dtoNodeId(framework: 'nestjs' | 'aspnet-core', dto: { name: string; file: string }): string {
  return `dto:${framework}:${dto.file}:${dto.name}`;
}

function ensureNestDtoNode(graph: DependencyGraph, dto: NestDtoInfo): { id: string; created: boolean } {
  const id = dtoNodeId('nestjs', dto);
  const created = safeAddNode(
    graph,
    createFrameworkNode({
      id,
      type: 'DTO',
      name: dto.name,
      filePath: dto.file,
      line: dto.line,
      column: dto.column,
      metadata: {
        layer: 'backend',
        framework: 'nestjs',
        dtoRole: dto.role,
        declaredBy: dto.declaredBy,
        fieldCount: dto.fields.length,
        fields: dto.fields.map((f) => f.name),
      },
    }),
  );
  return { id, created };
}

/**
 * Adds NestJS modules, controllers, services, DTOs, and endpoint handlers to an existing
 * `@fssync/graph`, unifying backend endpoints onto canonical `operation:METHOD /path` nodes.
 */
export function addNestJsToGraph(
  graph: DependencyGraph,
  nest: NestAnalysisResult,
  contract?: ApiContract,
): { nodesAdded: number; edgesAdded: number; unifiedOperations: number; diagnostics: AdapterDiagnostic[] } {
  let nodesAdded = 0;
  let edgesAdded = 0;
  let unifiedOperations = 0;

  const serviceByName = new Map(nest.services.map((s) => [s.name, s]));
  const controllerByName = new Map(nest.controllers.map((c) => [c.name, c]));
  const dtoByName = new Map(nest.dtos.map((d) => [d.name, d]));

  // 1. DTOs
  for (const dto of nest.dtos) {
    if (ensureNestDtoNode(graph, dto).created) nodesAdded += 1;
  }

  // 2. Services
  for (const svc of nest.services) {
    if (
      safeAddNode(
        graph,
        createFrameworkNode({
          id: svc.id,
          type: 'FUNCTION',
          name: svc.name,
          filePath: svc.file,
          line: svc.line,
          column: svc.column,
          metadata: {
            layer: 'backend',
            framework: 'nestjs',
            role: 'service',
            methods: [...svc.methods],
          },
        }),
      )
    ) {
      nodesAdded += 1;
    }
  }

  // Service -> Service DI & DTO -> Service edges
  for (const svc of nest.services) {
    for (const dep of svc.injectedDependencies) {
      const targetSvc = serviceByName.get(dep.serviceName);
      if (!targetSvc) continue;
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: targetSvc.id,
            target: svc.id,
            type: 'DEPENDS_ON',
            provenance: 'observed',
            confidence: 'high',
            evidence: [`nestjs-di ${svc.name} injects ${targetSvc.name}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }
    for (const dtoName of svc.dtoDependencies) {
      const dto = dtoByName.get(dtoName);
      if (!dto) continue;
      const { id: dId } = ensureNestDtoNode(graph, dto);
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: dId,
            target: svc.id,
            type: 'USES_DTO',
            provenance: 'observed',
            confidence: 'high',
            evidence: [`nestjs-service-dto ${svc.name} uses ${dto.name}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }
  }

  // 3. Controllers
  for (const ctrl of nest.controllers) {
    if (
      safeAddNode(
        graph,
        createFrameworkNode({
          id: ctrl.id,
          type: 'MODULE',
          name: ctrl.name,
          filePath: ctrl.file,
          line: ctrl.line,
          column: ctrl.column,
          metadata: {
            layer: 'backend',
            framework: 'nestjs',
            role: 'controller',
            prefix: ctrl.prefix,
            guards: [...ctrl.guards],
            authMetadata: [...ctrl.authMetadata],
            swaggerTags: [...ctrl.swaggerTags],
          },
        }),
      )
    ) {
      nodesAdded += 1;
    }
    for (const dep of ctrl.injectedDependencies) {
      const svc = serviceByName.get(dep.serviceName);
      if (!svc) continue;
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: svc.id,
            target: ctrl.id,
            type: 'DEPENDS_ON',
            provenance: 'observed',
            confidence: 'high',
            evidence: [`nestjs-di ${ctrl.name} injects ${svc.name}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }
  }

  // 4. Modules
  for (const mod of nest.modules) {
    if (
      safeAddNode(
        graph,
        createFrameworkNode({
          id: mod.id,
          type: 'MODULE',
          name: mod.name,
          filePath: mod.file,
          line: mod.line,
          column: mod.column,
          metadata: {
            layer: 'backend',
            framework: 'nestjs',
            role: 'module',
            imports: [...mod.imports],
            controllers: [...mod.controllers],
            providers: [...mod.providers],
            exports: [...mod.exports],
          },
        }),
      )
    ) {
      nodesAdded += 1;
    }
    for (const ctrlName of mod.controllers) {
      const ctrl = controllerByName.get(ctrlName);
      if (!ctrl) continue;
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: ctrl.id,
            target: mod.id,
            type: 'DEPENDS_ON',
            provenance: 'observed',
            confidence: 'high',
            evidence: [`nestjs-module ${mod.name} declares controller ${ctrl.name}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }
    for (const provName of mod.providers) {
      const svc = serviceByName.get(provName);
      if (!svc) continue;
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: svc.id,
            target: mod.id,
            type: 'DEPENDS_ON',
            provenance: 'observed',
            confidence: 'high',
            evidence: [`nestjs-module ${mod.name} provides ${svc.name}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }
  }

  // 5. Endpoints -> DTOs, Services, Controllers, and Canonical API_OPERATIONs
  for (const ep of nest.endpoints) {
    if (
      safeAddNode(
        graph,
        createFrameworkNode({
          id: ep.id,
          type: 'FUNCTION',
          name: `${ep.controllerName}.${ep.handlerName}`,
          filePath: ep.file,
          line: ep.line,
          column: ep.column,
          metadata: {
            layer: 'backend',
            framework: 'nestjs',
            role: 'endpoint',
            controller: ep.controllerName,
            handler: ep.handlerName,
            method: ep.httpMethod,
            path: ep.canonicalPath,
            guards: [...ep.guards],
            authMetadata: [...ep.authMetadata],
            provenance: ep.provenance,
          },
        }),
      )
    ) {
      nodesAdded += 1;
    }

    const ctrl = controllerByName.get(ep.controllerName);
    if (ctrl) {
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: ep.id,
            target: ctrl.id,
            type: 'ENCLOSED_BY',
            provenance: 'observed',
            confidence: 'high',
            evidence: [`nestjs-controller-method ${ep.controllerName}.${ep.handlerName}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }

    // Service -> Endpoint (impact flows from service change to endpoint to API_OPERATION to frontend!)
    for (const call of ep.serviceCalls) {
      const svc = serviceByName.get(call.serviceName);
      if (!svc) continue;
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: svc.id,
            target: ep.id,
            type: 'CALLS',
            provenance: call.provenance,
            confidence: 'high',
            evidence: [`nestjs-service-call ${ep.controllerName}.${ep.handlerName} -> ${svc.name}.${call.methodName}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }

    // DTO -> Endpoint (impact flows from DTO change to endpoint to API_OPERATION to frontend!)
    for (const dto of [ep.requestBodyDto, ep.queryDto, ep.responseDto]) {
      if (!dto) continue;
      const { id: dId, created } = ensureNestDtoNode(graph, dto);
      if (created) nodesAdded += 1;
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: dId,
            target: ep.id,
            type: 'USES_DTO',
            provenance: dto.declaredBy === 'inferred' ? 'inferred' : 'observed',
            confidence: dto.unresolvedReason ? 'low' : 'high',
            evidence: [`nestjs-dto-${dto.role} ${dto.name} (${dto.declaredBy})`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }

    // Endpoint -> Canonical API_OPERATION (no duplicate API_OPERATION nodes!)
    if (ep.httpMethod && ep.canonicalPath && ep.provenance !== 'unresolved') {
      const op = resolveCanonicalOperation(ep.httpMethod, ep.canonicalPath, contract);
      const existedBefore = Boolean(graph.getNode(op.id));
      const { created } = ensureOperationNode(graph, op.method, op.path);
      if (created) nodesAdded += 1;
      if (existedBefore || op.matchedOpenApi) unifiedOperations += 1;

      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: ep.id,
            target: op.id,
            type: 'DEPENDS_ON',
            provenance: ep.provenance,
            confidence: ep.confidence,
            evidence: [
              `backend-implements-operation ${op.method} ${op.path}`,
              ...ep.evidence,
            ],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }
  }

  const diagnostics: AdapterDiagnostic[] = nest.diagnostics.map((d) => ({
    framework: 'nestjs',
    severity: d.severity,
    code: d.code,
    file: d.file,
    line: d.line,
    column: d.column,
    message: d.message,
    provenance: d.provenance,
    evidence: d.evidence,
  }));

  return { nodesAdded, edgesAdded, unifiedOperations, diagnostics };
}

/**
 * Adds ASP.NET Core routes, DI registrations, and service links onto the shared
 * `@fssync/graph`. Roslyn results use observed/high provenance; the static subset
 * keeps inferred/medium. Optional Roslyn extras (EF, auth, business rules, tests)
 * are additive and reuse existing node/edge types where semantics match.
 */
export function addAspNetCoreToGraph(
  graph: DependencyGraph,
  aspnet: AspNetAnalysisResult | AspNetUnifiedAnalysis,
  contract?: ApiContract,
): { nodesAdded: number; edgesAdded: number; unifiedOperations: number; diagnostics: AdapterDiagnostic[] } {
  let nodesAdded = 0;
  let edgesAdded = 0;
  let unifiedOperations = 0;

  const unified = aspnet as AspNetUnifiedAnalysis;
  const isRoslyn = unified.analyzerMode === 'roslyn-semantic';
  const edgeProvenance = isRoslyn ? ('observed' as const) : ('inferred' as const);
  const edgeConfidence = isRoslyn ? ('high' as const) : ('medium' as const);

  const serviceNodeIds = new Map<string, string>();

  for (const di of aspnet.diRegistrations) {
    const implId = `aspnet:service:${di.file}:${di.implementationName}`;
    if (
      safeAddNode(
        graph,
        createFrameworkNode({
          id: implId,
          type: 'FUNCTION',
          name: di.implementationName,
          filePath: di.file,
          line: di.line,
          column: di.column,
          metadata: {
            layer: 'backend',
            framework: 'aspnet-core',
            role: 'service',
            diLifetime: di.lifetime,
            serviceInterface: di.interfaceName,
            analyzerMode: unified.analyzerMode ?? 'static-subset',
          },
        }),
      )
    ) {
      nodesAdded += 1;
    }
    serviceNodeIds.set(di.interfaceName, implId);
    serviceNodeIds.set(di.implementationName, implId);
  }

  for (const route of aspnet.routes) {
    if (
      safeAddNode(
        graph,
        createFrameworkNode({
          id: route.id,
          type: 'FUNCTION',
          name: `${route.controllerName}.${route.handlerName}`,
          filePath: route.file,
          line: route.line,
          column: route.column,
          metadata: {
            layer: 'backend',
            framework: 'aspnet-core',
            role: 'endpoint',
            method: route.method,
            path: route.canonicalPath,
            authMetadata: [...route.authMetadata],
            provenance: route.provenance,
            analyzerMode: unified.analyzerMode ?? 'static-subset',
          },
        }),
      )
    ) {
      nodesAdded += 1;
    }

    for (const svcType of route.serviceDependencies) {
      let svcId = serviceNodeIds.get(svcType);
      if (!svcId) {
        svcId = `aspnet:service-ref:${route.file}:${svcType}`;
        if (
          safeAddNode(
            graph,
            createFrameworkNode({
              id: svcId,
              type: 'FUNCTION',
              name: svcType,
              filePath: route.file,
              line: route.line,
              column: route.column,
              metadata: {
                layer: 'backend',
                framework: 'aspnet-core',
                role: 'service',
              },
            }),
          )
        ) {
          nodesAdded += 1;
        }
        serviceNodeIds.set(svcType, svcId);
      }
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: svcId,
            target: route.id,
            type: 'DEPENDS_ON',
            provenance: edgeProvenance,
            confidence: edgeConfidence,
            evidence: [`aspnet-di ${route.controllerName} injects ${svcType}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }

    for (const dto of [route.requestBodyDto, route.responseDto]) {
      if (!dto) continue;
      const dId = dtoNodeId('aspnet-core', dto);
      if (
        safeAddNode(
          graph,
          createFrameworkNode({
            id: dId,
            type: 'DTO',
            name: dto.name,
            filePath: dto.file,
            line: dto.line,
            column: dto.column,
            metadata: {
              layer: 'backend',
              framework: 'aspnet-core',
              dtoRole: dto.role,
            },
          }),
        )
      ) {
        nodesAdded += 1;
      }
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: dId,
            target: route.id,
            type: 'USES_DTO',
            provenance: edgeProvenance,
            confidence: edgeConfidence,
            evidence: [`aspnet-dto-${dto.role} ${dto.name}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }

    if (route.method && route.canonicalPath) {
      const op = resolveCanonicalOperation(route.method, route.canonicalPath, contract);
      const existedBefore = Boolean(graph.getNode(op.id));
      const { created } = ensureOperationNode(graph, op.method, op.path);
      if (created) nodesAdded += 1;
      if (existedBefore || op.matchedOpenApi) unifiedOperations += 1;
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: route.id,
            target: op.id,
            type: 'DEPENDS_ON',
            provenance: edgeProvenance,
            confidence: edgeConfidence,
            evidence: [`aspnet-implements-operation ${op.method} ${op.path}`, ...route.evidence],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }
  }

  if (unified.roslyn) {
    for (const entity of unified.roslyn.efModels) {
      const entityId = `aspnet:entity:${entity.span.file}:${entity.entityName}`;
      if (
        safeAddNode(
          graph,
          createFrameworkNode({
            id: entityId,
            type: 'DTO',
            name: entity.entityName,
            filePath: entity.span.file,
            line: entity.span.line,
            column: entity.span.column,
            metadata: {
              layer: 'backend',
              framework: 'aspnet-core',
              role: 'ef-entity',
              ...(entity.dbContextName ? { dbContext: entity.dbContextName } : {}),
              ...(entity.dbSetName ? { dbSet: entity.dbSetName } : {}),
              schemaGuarantee: entity.schemaGuarantee ?? 'declared-model-not-deployed-schema',
            },
          }),
        )
      ) {
        nodesAdded += 1;
      }

      for (const svc of aspnet.serviceDependencies) {
        if (!svc.serviceType.includes('DbContext') && svc.serviceType !== entity.dbContextName) continue;
        const svcId =
          serviceNodeIds.get(svc.serviceType) ??
          serviceNodeIds.get(svc.controllerName);
        if (!svcId) continue;
        if (
          safeAddEdge(
            graph,
            createFrameworkEdge({
              source: svcId,
              target: entityId,
              type: 'DEPENDS_ON',
              provenance: 'observed',
              confidence: 'medium',
              evidence: [`aspnet-ef ${svc.serviceType} -> ${entity.entityName}`],
            }),
          )
        ) {
          edgesAdded += 1;
        }
      }
    }

    for (const auth of unified.roslyn.authDeclarations) {
      if (auth.policies.length === 0 && auth.roles.length === 0 && auth.kind !== 'AllowAnonymous') continue;
      const policyName =
        auth.policies[0] ||
        (auth.roles.length > 0 ? auth.roles.join(',') : '') ||
        auth.kind ||
        'authorization';
      const authId = `aspnet:auth:${auth.span.file}:${auth.span.line}:${policyName}`;
      if (
        safeAddNode(
          graph,
          createFrameworkNode({
            id: authId,
            type: 'FUNCTION',
            name: policyName,
            filePath: auth.span.file,
            line: auth.span.line,
            column: auth.span.column,
            metadata: {
              layer: 'backend',
              framework: 'aspnet-core',
              role: 'authorization',
              kind: auth.kind,
              roles: [...auth.roles],
              policies: [...auth.policies],
              securityGuarantee: auth.securityGuarantee ?? 'none-static-observation-only',
            },
          }),
        )
      ) {
        nodesAdded += 1;
      }
      if (auth.target.startsWith('backend:endpoint:')) {
        if (
          safeAddEdge(
            graph,
            createFrameworkEdge({
              source: authId,
              target: auth.target,
              type: 'DEPENDS_ON',
              provenance: 'observed',
              confidence: 'high',
              evidence: [`aspnet-auth ${auth.kind} on ${auth.target}`],
            }),
          )
        ) {
          edgesAdded += 1;
        }
      }
    }

    for (const test of unified.roslyn.tests) {
      const testId = `aspnet:test:${test.span.file}:${test.className}.${test.methodName}`;
      if (
        safeAddNode(
          graph,
          createFrameworkNode({
            id: testId,
            type: 'FUNCTION',
            name: `${test.className}.${test.methodName}`,
            filePath: test.span.file,
            line: test.span.line,
            column: test.span.column,
            metadata: {
              layer: 'backend',
              framework: 'aspnet-core',
              role: 'test',
              testFramework: test.framework,
            },
          }),
        )
      ) {
        nodesAdded += 1;
      }
    }
  }

  const contractDiagnostics: AdapterDiagnostic[] = [];
  if (contract) {
    const declared = unified.declaredDtos ?? [];
    const validation = validateAspNetAgainstContract(contract, aspnet.routes, declared);
    for (const finding of validation.findings) {
      if (finding.ruleId === 'BACKEND_UNRESOLVED_METADATA') continue;
      contractDiagnostics.push({
        framework: 'aspnet-core',
        severity: finding.severity === 'info' ? 'info' : finding.severity,
        code: finding.ruleId,
        file: finding.file ?? aspnet.routes[0]?.file ?? '',
        line: finding.line ?? 1,
        column: finding.column ?? 1,
        message: finding.description,
        provenance: finding.provenance,
      });
    }
  }

  return {
    nodesAdded,
    edgesAdded,
    unifiedOperations,
    diagnostics: [...aspnet.diagnostics, ...contractDiagnostics],
  };
}

/**
 * Adds TanStack Query cache keys, key factories, query/mutation hooks, and invalidation
 * relationships to an existing `@fssync/graph`, reusing existing structure nodes when present.
 */
export function addTanStackQueryToGraph(
  graph: DependencyGraph,
  tanstack: TanStackQueryAnalysis,
  structureNodes: readonly StructureNode[] = [],
): { nodesAdded: number; edgesAdded: number; diagnostics: AdapterDiagnostic[] } {
  let nodesAdded = 0;
  let edgesAdded = 0;

  if (!tanstack.detected) {
    return { nodesAdded: 0, edgesAdded: 0, diagnostics: [] };
  }

  const findEnclosingGraphNode = (file: string, symbolName?: string): string | undefined => {
    if (!symbolName) return undefined;
    const match = structureNodes.find(
      (n) => n.kind !== 'MODULE' && n.file === file && n.name === symbolName && graph.getNode(n.id),
    );
    return match?.id;
  };

  const ensureCacheKeyNode = (
    canonicalKey: string,
    staticPrefix: readonly string[],
    dynamic: boolean,
  ): string => {
    const id = `cache-key:${canonicalKey}`;
    if (
      safeAddNode(
        graph,
        createFrameworkNode({
          id,
          type: 'DTO',
          name: `QueryKey ${canonicalKey}`,
          metadata: {
            layer: 'cache',
            framework: 'tanstack-query',
            role: 'cache-key',
            canonicalKey,
            staticPrefix: [...staticPrefix],
            dynamic,
          },
        }),
      )
    ) {
      nodesAdded += 1;
    }
    return id;
  };

  // 1. Key factories
  for (const factory of tanstack.factories) {
    if (
      safeAddNode(
        graph,
        createFrameworkNode({
          id: factory.id,
          type: 'FUNCTION',
          name: factory.name,
          filePath: factory.file,
          line: factory.line,
          column: factory.column,
          metadata: {
            layer: 'cache',
            framework: 'tanstack-query',
            role: 'query-key-factory',
            keys: factory.entries.map((e) => e.key.canonicalKey),
          },
        }),
      )
    ) {
      nodesAdded += 1;
    }
    for (const entry of factory.entries) {
      const keyId = ensureCacheKeyNode(
        entry.key.canonicalKey,
        entry.key.staticPrefix,
        entry.key.dynamic,
      );
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: factory.id,
            target: keyId,
            type: 'REFERENCES',
            provenance: entry.key.provenance,
            confidence: entry.key.dynamic ? 'low' : 'high',
            evidence: [`tanstack-key-factory ${factory.name}.${entry.member}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }
  }

  // 2. Queries -> Cache Keys
  const queryIdToGraphNode = new Map<string, string>();
  for (const q of tanstack.queries) {
    const existingHookId = findEnclosingGraphNode(q.file, q.enclosingSymbol);
    const qNodeId = existingHookId ?? q.id;
    if (!existingHookId) {
      if (
        safeAddNode(
          graph,
          createFrameworkNode({
            id: qNodeId,
            type: 'REACT_HOOK',
            name: q.enclosingSymbol ?? `${q.hookKind}(${q.queryKey.canonicalKey})`,
            filePath: q.file,
            line: q.line,
            column: q.column,
            metadata: {
              layer: 'cache',
              framework: 'tanstack-query',
              role: 'query',
              hookKind: q.hookKind,
              queryKey: q.queryKey.canonicalKey,
            },
          }),
        )
      ) {
        nodesAdded += 1;
      }
    }
    queryIdToGraphNode.set(q.id, qNodeId);

    const keyId = ensureCacheKeyNode(
      q.queryKey.canonicalKey,
      q.queryKey.staticPrefix,
      q.queryKey.dynamic,
    );
    if (
      safeAddEdge(
        graph,
        createFrameworkEdge({
          source: keyId,
          target: qNodeId,
          type: 'DEPENDS_ON',
          provenance: q.queryKey.provenance,
          confidence: q.queryKey.dynamic ? 'low' : 'high',
          evidence: [`tanstack-${q.hookKind} queryKey ${q.queryKey.canonicalKey}`],
        }),
      )
    ) {
      edgesAdded += 1;
    }
  }

  // 3. Mutations -> Cache Keys + Invalidation Links
  const mutationIdToGraphNode = new Map<string, string>();
  for (const m of tanstack.mutations) {
    const existingHookId = findEnclosingGraphNode(m.file, m.enclosingSymbol);
    const mNodeId = existingHookId ?? m.id;
    if (!existingHookId) {
      if (
        safeAddNode(
          graph,
          createFrameworkNode({
            id: mNodeId,
            type: 'REACT_HOOK',
            name: m.enclosingSymbol ?? `useMutation(${m.file}:${m.line})`,
            filePath: m.file,
            line: m.line,
            column: m.column,
            metadata: {
              layer: 'cache',
              framework: 'tanstack-query',
              role: 'mutation',
              cacheEffects: m.cacheEffects.map((e) => `${e.kind}:${e.key.canonicalKey}`),
            },
          }),
        )
      ) {
        nodesAdded += 1;
      }
    }
    mutationIdToGraphNode.set(m.id, mNodeId);

    for (const effect of m.cacheEffects) {
      const keyId = ensureCacheKeyNode(
        effect.key.canonicalKey,
        effect.key.staticPrefix,
        effect.key.dynamic,
      );
      if (
        safeAddEdge(
          graph,
          createFrameworkEdge({
            source: keyId,
            target: mNodeId,
            type: 'REFERENCES',
            provenance: effect.provenance,
            confidence: effect.key.dynamic ? 'low' : 'high',
            evidence: [`tanstack-${effect.kind} ${effect.key.canonicalKey}`],
          }),
        )
      ) {
        edgesAdded += 1;
      }
    }
  }

  // Invalidation prefix links: link mutation cache-key -> matched query cache-key (when prefix differs)
  for (const link of tanstack.invalidationLinks) {
    if (link.effectKey !== link.queryKey) {
      const effKeyId = `cache-key:${link.effectKey}`;
      const qKeyId = `cache-key:${link.queryKey}`;
      if (graph.getNode(effKeyId) && graph.getNode(qKeyId)) {
        if (
          safeAddEdge(
            graph,
            createFrameworkEdge({
              source: effKeyId,
              target: qKeyId,
              type: 'DEPENDS_ON',
              provenance: link.provenance,
              confidence: 'high',
              evidence: [
                `tanstack-${link.effectKind}-${link.matchKind} ${link.effectKey} -> ${link.queryKey}`,
              ],
            }),
          )
        ) {
          edgesAdded += 1;
        }
      }
    }
  }

  // Standalone getQueryData / setQueryData / invalidateQueries
  for (const eff of tanstack.standaloneCacheEffects) {
    const owner = findEnclosingGraphNode(eff.file, eff.enclosingSymbol);
    if (!owner) continue;
    const keyId = ensureCacheKeyNode(eff.key.canonicalKey, eff.key.staticPrefix, eff.key.dynamic);
    if (
      safeAddEdge(
        graph,
        createFrameworkEdge({
          source: keyId,
          target: owner,
          type: 'REFERENCES',
          provenance: eff.provenance,
          confidence: eff.key.dynamic ? 'low' : 'high',
          evidence: [`tanstack-${eff.kind} ${eff.key.canonicalKey}`],
        }),
      )
    ) {
      edgesAdded += 1;
    }
  }

  const diagnostics: AdapterDiagnostic[] = tanstack.diagnostics.map((d) => ({
    framework: 'tanstack-query',
    severity: d.severity,
    code: d.code,
    file: d.file,
    line: d.line,
    column: d.column,
    message: d.message,
    provenance: d.provenance,
    evidence: d.evidence,
  }));

  return { nodesAdded, edgesAdded, diagnostics };
}
