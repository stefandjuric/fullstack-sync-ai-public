import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseOpenApi } from '@fssync/openapi';
import { analyzeNestJsBackend } from '@fssync/react-analyzer';
import { discoverProject } from '../discovery.js';
import { runDoctor } from '../doctor.js';
import { analyzeChangeImpact } from '../impact.js';
import { buildProjectDependencyGraph } from '../project-graph.js';
import { analyzeAspNetCoreSubset, stripCSharpCommentsPreservingLines } from './aspnet-adapter.js';
import { validateNestJsAgainstContract } from './nestjs-contract.js';
import { scoreOperationSets, validateAspNetAgainstContract } from './aspnet-contract.js';
import type { ExtractedBackendRoute, ExtractedRouteDto } from './adapter.js';

const tempDirs: string[] = [];

function createTempProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f8-core-'));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('F8.2b NestJS-to-OpenAPI contract validation', () => {
  it('detects method mismatch, missing route, request/response DTO mismatch, and unresolved metadata', () => {
    const dir = createTempProject({
      'api/src/orders.dto.ts': `
        export class CreateOrderDto {
          title!: string;
          amount!: string; // incompatible with OpenAPI number
          secretExtra!: string; // forbidden by additionalProperties: false
        }
        export class OrderRespDto {
          id!: number; // incompatible with OpenAPI string
        }
      `,
      'api/src/orders.controller.ts': `
        import { CreateOrderDto, OrderRespDto } from './orders.dto';
        @Controller('api/orders')
        export class OrdersController {
          @Post()
          create(@Body() dto: CreateOrderDto): Promise<OrderRespDto> {
            void dto;
            return Promise.resolve({ id: 1 });
          }

          @Delete(':id')
          wrongMethod(@Param('id') id: string) { return id; }

          @Get('internal/health')
          undocumented() { return 'ok'; }

          @Get(computeDynamicPath())
          dynamicEp() { return 'dyn'; }
        }
      `,
    });

    const contract = parseOpenApi(
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Orders', version: '1.0.0' },
        paths: {
          '/api/orders': {
            post: {
              requestBody: {
                required: true,
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      additionalProperties: false,
                      required: ['title', 'customerId'],
                      properties: {
                        title: { type: 'string' },
                        customerId: { type: 'string' },
                        amount: { type: 'number' },
                      },
                    },
                  },
                },
              },
              responses: {
                '200': {
                  description: 'ok',
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        required: ['id'],
                        properties: { id: { type: 'string' } },
                      },
                    },
                  },
                },
              },
            },
          },
          '/api/orders/{id}': {
            get: { responses: { '200': { description: 'ok' } } },
          },
          '/api/legacy': {
            get: { responses: { '200': { description: 'ok' } } },
          },
        },
      }),
    );

    const nest = analyzeNestJsBackend({ projectRoot: dir, backendRoot: path.join(dir, 'api') });
    const validation = validateNestJsAgainstContract(contract, nest);

    expect(validation.matchedEndpoints).toHaveLength(1);
    expect(validation.unresolvedEndpoints).toBe(1);

    const ruleIds = new Set(validation.findings.map((f) => f.ruleId));
    expect(ruleIds.has('BACKEND_HTTP_METHOD_MISMATCH')).toBe(true);
    expect(ruleIds.has('BACKEND_ROUTE_MISSING_IN_OPENAPI')).toBe(true);
    expect(ruleIds.has('OPENAPI_OPERATION_UNMATCHED_IN_BACKEND')).toBe(true);
    expect(ruleIds.has('BACKEND_REQUEST_DTO_MISMATCH')).toBe(true);
    expect(ruleIds.has('BACKEND_RESPONSE_DTO_MISMATCH')).toBe(true);
    expect(ruleIds.has('BACKEND_UNRESOLVED_METADATA')).toBe(true);

    // Dynamic unresolved metadata must stay warning, never confirmed error
    const unresolvedFinding = validation.findings.find(
      (f) => f.ruleId === 'BACKEND_UNRESOLVED_METADATA',
    )!;
    expect(unresolvedFinding.severity).toBe('warning');
  });
});

describe('F8.3 ASP.NET Core static subset adapter', () => {
  it('extracts controller routes, Minimal API MapGroup, [Authorize], DI registrations, and flags unsupported C# patterns', () => {
    const dir = createTempProject({
      'backend/Program.cs': `
        // builder.Services.AddScoped<IFake, Fake>(); // commented out!
        builder.Services.AddScoped<IOrderService, OrderService>();
        var v2 = app.MapGroup("/api/v2");
        v2.MapGet("/health", () => "ok").RequireAuthorization();
        v2.MapPost(dynamicRouteVar, () => "nope");
      `,
      'backend/Controllers/OrdersController.cs': `
        /* [HttpDelete("fake")] */
        [ApiController]
        [Route("api/[controller]")]
        [Authorize(Roles = "Admin")]
        public class OrdersController : ControllerBase {
          private readonly IOrderService _orders;
          public OrdersController(IOrderService orders) { _orders = orders; }

          [HttpGet("{id:guid}")]
          public async Task<ActionResult<OrderDto>> GetById(Guid id) { return Ok(); }

          [HttpPost]
          public async Task<ActionResult<OrderDto>> Create([FromBody] CreateOrderDto dto) { return Ok(); }

          [HttpGet(DynamicConst)]
          public IActionResult BadDynamic() { return Ok(); }
        }

        [ApiController]
        [Route("api/partial")]
        public partial class PartialController : ControllerBase {
          [HttpGet]
          public IActionResult Ping() { return Ok(); }
        }
      `,
    });

    expect(stripCSharpCommentsPreservingLines('a // b\nc /* d\ne */ f')).toBe('a     \nc     \n     f');

    const res = analyzeAspNetCoreSubset({
      projectRoot: dir,
      backendRoot: path.join(dir, 'backend'),
    });

    expect(res.diRegistrations).toHaveLength(1);
    expect(res.diRegistrations[0]!.interfaceName).toBe('IOrderService');
    expect(res.diRegistrations[0]!.implementationName).toBe('OrderService');

    const canonicalRoutes = res.routes.map((r) => `${r.method} ${r.canonicalPath}`).sort();
    expect(canonicalRoutes).toContain('GET /api/orders/{id}');
    expect(canonicalRoutes).toContain('POST /api/orders');
    expect(canonicalRoutes).toContain('GET /api/v2/health');
    expect(canonicalRoutes).not.toContain('DELETE /api/orders/fake');

    // Every ASP.NET Core subset route must stay explicitly labeled inferred / medium
    for (const r of res.routes) {
      expect(r.provenance).toBe('inferred');
      expect(r.confidence).toBe('medium');
    }

    const diagCodes = res.diagnostics.map((d) => d.code);
    expect(diagCodes).toContain('ASPNET_DYNAMIC_MINIMAL_API_ROUTE');
    expect(diagCodes).toContain('ASPNET_DYNAMIC_HTTP_TEMPLATE');
    expect(diagCodes).toContain('ASPNET_UNSUPPORTED_CLASS_SHAPE');
  });
});

describe('F8.4 + F8.5 + Phase G: Cross-layer dependency graph, impact, discovery & doctor', () => {
  it('unifies backend NestJS DTO/Service/Endpoint -> canonical API_OPERATION -> Frontend Call -> TanStack Query -> React Component', () => {
    const dir = createTempProject({
      'pnpm-workspace.yaml': 'packages:\n  - apps/*\n',
      'openapi.json': JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'FullStack Orders', version: '1.0.0' },
        paths: {
          '/api/orders': {
            get: {
              responses: {
                '200': {
                  description: 'ok',
                  content: {
                    'application/json': {
                      schema: {
                        type: 'array',
                        items: {
                          type: 'object',
                          required: ['id', 'title'],
                          properties: { id: { type: 'string' }, title: { type: 'string' } },
                        },
                      },
                    },
                  },
                },
              },
            },
            post: {
              requestBody: {
                required: true,
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      required: ['title'],
                      properties: { title: { type: 'string' } },
                    },
                  },
                },
              },
              responses: { '201': { description: 'created' } },
            },
          },
        },
      }),
      'apps/api/package.json': JSON.stringify({
        name: 'api',
        dependencies: { '@nestjs/common': '^11.0.0', '@nestjs/core': '^11.0.0' },
        devDependencies: { typescript: '^5.9.0' },
      }),
      'apps/api/tsconfig.json': JSON.stringify({
        compilerOptions: { target: 'ES2022', module: 'ESNext', experimentalDecorators: true, noEmit: true },
        include: ['src/**/*'],
      }),
      'apps/api/src/orders.dto.ts': `
        export class CreateOrderDto { title!: string; }
        export class OrderResponseDto { id!: string; title!: string; }
      `,
      'apps/api/src/orders.service.ts': `
        import { CreateOrderDto, OrderResponseDto } from './orders.dto';
        @Injectable()
        export class OrdersService {
          list(): Promise<OrderResponseDto[]> { return Promise.resolve([]); }
          create(dto: CreateOrderDto): Promise<OrderResponseDto> { return Promise.resolve({ id: '1', title: dto.title }); }
        }
      `,
      'apps/api/src/orders.controller.ts': `
        import { CreateOrderDto, OrderResponseDto } from './orders.dto';
        import { OrdersService } from './orders.service';
        @Controller('api/orders')
        export class OrdersController {
          constructor(private readonly ordersService: OrdersService) {}
          @Get()
          list(): Promise<OrderResponseDto[]> { return this.ordersService.list(); }
          @Post()
          create(@Body() dto: CreateOrderDto): Promise<OrderResponseDto> { return this.ordersService.create(dto); }
        }
      `,
      'apps/web/package.json': JSON.stringify({
        name: 'web',
        dependencies: { react: '^19.0.0', '@tanstack/react-query': '^5.0.0' },
        devDependencies: { typescript: '^5.9.0' },
      }),
      'apps/web/tsconfig.json': JSON.stringify({
        compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx', strict: true, noEmit: true },
        include: ['src/**/*'],
      }),
      'apps/web/src/orders.tsx': `
        import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
        export interface Order { id: string; title: string; }
        export const orderKeys = { all: ['orders'] as const };
        export async function fetchOrders(): Promise<Order[]> {
          const r = await fetch('/api/orders');
          return r.json() as Promise<Order[]>;
        }
        export async function createOrder(title: string): Promise<void> {
          await fetch('/api/orders', { method: 'POST', body: JSON.stringify({ title }) });
        }
        export function useOrders() {
          return useQuery({ queryKey: orderKeys.all, queryFn: fetchOrders });
        }
        export function useCreateOrder() {
          const qc = useQueryClient();
          return useMutation({
            mutationFn: createOrder,
            onSuccess: () => { qc.invalidateQueries({ queryKey: orderKeys.all }); },
          });
        }
        export function OrdersPage() {
          const orders = useOrders();
          const create = useCreateOrder();
          void orders;
          void create;
          return <div />;
        }
      `,
    });

    // Phase G: Discovery detects React + TanStack Query frontend & NestJS backend cleanly without ambiguity
    const disc = discoverProject(dir);
    expect(disc.status).toBe('confirmed');
    expect(disc.detectedFrontendFrameworks).toEqual(['react', 'tanstack-query', 'typescript']);
    expect(disc.detectedBackendFrameworks).toEqual(['nestjs']);
    expect(disc.suggestedConfig?.backend.root).toBe('./apps/api');
    expect(disc.suggestedConfig?.backend.framework).toBe('nestjs');

    // Write discovered config and run doctor
    const cfgPath = path.join(dir, 'fssync.config.json');
    fs.writeFileSync(cfgPath, JSON.stringify(disc.suggestedConfig, null, 2));
    const doc = runDoctor({ projectRoot: dir });
    expect(doc.ok).toBe(true);
    expect(doc.frameworks?.configuredBackendAdapter).toBe('nestjs');
    expect(doc.checks.some((c) => c.id === 'backend-adapter' && c.status === 'ok')).toBe(true);

    // Phase E: Cross-layer graph has ZERO duplicate API_OPERATION nodes
    const snap = buildProjectDependencyGraph({
      projectRoot: dir,
      config: disc.suggestedConfig!,
    });
    const postOps = snap.nodes.filter((n) => n.id === 'operation:POST /api/orders');
    expect(postOps).toHaveLength(1);
    expect(snap.frameworkCoverage?.backendFramework).toBe('nestjs');
    expect(snap.frameworkCoverage?.tanstackDetected).toBe(true);
    expect(snap.frameworkCoverage?.unifiedOperations).toBeGreaterThanOrEqual(2);

    // Impact from CreateOrderDto -> NestJS endpoint -> POST /api/orders -> frontend createOrder -> useCreateOrder -> OrdersPage!
    const createDtoNode = snap.nodes.find((n) => n.type === 'DTO' && n.name === 'CreateOrderDto')!;
    const dtoImpact = analyzeChangeImpact(snap, {
      nodeId: createDtoNode.id,
      relation: 'semantic',
      maxDepth: 10,
    });
    const impactedNames = dtoImpact.impacted.map((i) => i.name);
    expect(impactedNames).toContain('OrdersController.create');
    expect(impactedNames).toContain('POST /api/orders');
    expect(impactedNames).toContain('createOrder');
    expect(impactedNames).toContain('useCreateOrder');
    expect(impactedNames).toContain('OrdersPage');

    // Impact from OrdersService -> reaches BOTH list and create endpoints AND OrdersPage!
    const serviceNode = snap.nodes.find((n) => n.name === 'OrdersService')!;
    const svcImpact = analyzeChangeImpact(snap, {
      nodeId: serviceNode.id,
      relation: 'semantic',
      maxDepth: 10,
    });
    expect(svcImpact.impacted.map((i) => i.name)).toContain('OrdersPage');

    // Impact from CacheKey -> reaches useOrders, useCreateOrder, and OrdersPage!
    const cacheKeyNode = snap.nodes.find((n) => n.id === 'cache-key:["orders"]')!;
    const cacheImpact = analyzeChangeImpact(snap, {
      nodeId: cacheKeyNode.id,
      relation: 'semantic',
      maxDepth: 6,
    });
    expect(cacheImpact.impacted.map((i) => i.name)).toContain('useOrders');
    expect(cacheImpact.impacted.map((i) => i.name)).toContain('OrdersPage');
  });
});

describe('F8.16 ASP.NET Core endpoint and DTO contract accuracy', () => {
  it('counts a trailing slash as a different canonical operation', () => {
    const score = scoreOperationSets(
      [{ method: 'GET', path: '/api/admin/users/' }],
      [{ method: 'GET', path: '/api/admin/users' }],
    );
    expect(score).toEqual({ truePositives: 0, falsePositives: 1, falseNegatives: 1 });
  });

  it('separates confirmed DTO mismatches from unresolved enum serialization', () => {
    const request: ExtractedRouteDto = {
      name: 'CreateNoteRequest',
      role: 'request-body',
      file: 'Notes.cs',
      line: 4,
      column: 1,
      declaredBy: 'type-annotation',
      shape: 'object',
      fields: [
        {
          name: 'title',
          typeText: 'string',
          kind: 'string',
          required: true,
          nullable: false,
          requiredSource: 'positional-no-default',
          jsonNameSource: 'camelCase-default',
          validationDecorators: ['MaximumLength:80'],
        },
        {
          name: 'sku',
          typeText: 'string',
          kind: 'string',
          required: true,
          nullable: false,
          requiredSource: 'attribute',
          jsonNameSource: 'attribute',
        },
        {
          name: 'nickname',
          typeText: 'string?',
          kind: 'string',
          required: false,
          nullable: true,
          requiredSource: 'positional-default',
          jsonNameSource: 'camelCase-default',
        },
      ],
    };
    const response: ExtractedRouteDto = {
      name: 'NoteResponse',
      role: 'response',
      file: 'Notes.cs',
      line: 20,
      column: 1,
      declaredBy: 'type-annotation',
      shape: 'array',
      fields: [
        {
          name: 'title',
          typeText: 'string',
          kind: 'string',
          required: true,
          nullable: false,
          requiredSource: 'positional-no-default',
          jsonNameSource: 'camelCase-default',
        },
        {
          name: 'state',
          typeText: 'NoteState',
          kind: 'enum',
          required: true,
          nullable: false,
          requiredSource: 'positional-no-default',
          jsonNameSource: 'camelCase-default',
          enumValues: ['Draft', 'Published'],
          enumSerialization: 'unresolved',
        },
        {
          name: 'name',
          typeText: 'string',
          kind: 'string',
          required: true,
          nullable: false,
          requiredSource: 'non-nullable',
          jsonNameSource: 'camelCase-default',
          inherited: true,
        },
      ],
    };
    const route: ExtractedBackendRoute = {
      id: 'notes',
      framework: 'aspnet-core',
      method: 'POST',
      rawPath: '/api/notes',
      canonicalPath: '/api/notes',
      controllerName: 'MinimalApi',
      handlerName: 'CreateNote',
      file: 'Notes.cs',
      line: 8,
      column: 9,
      provenance: 'observed',
      confidence: 'high',
      routeParams: [],
      guards: [],
      authMetadata: [],
      swaggerTags: [],
      requestBodyDto: request,
      responseDto: response,
      serviceDependencies: [],
      evidence: ['roslyn-minimal'],
    };
    const contract = parseOpenApi(
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Notes', version: '1.0.0' },
        paths: {
          '/api/notes': {
            post: {
              requestBody: {
                required: true,
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      additionalProperties: false,
                      required: ['title', 'sku'],
                      properties: {
                        title: { type: 'string', maxLength: 40 },
                        sku: { type: 'string' },
                        secret: { type: 'string' },
                      },
                    },
                  },
                },
              },
              responses: {
                '201': {
                  description: 'created',
                  content: {
                    'application/json': {
                      schema: {
                        type: 'array',
                        items: {
                          type: 'object',
                          required: ['title', 'state', 'name'],
                          properties: {
                            title: { type: 'string' },
                            state: { type: 'string', enum: ['Draft', 'Archived'] },
                            name: { type: 'string' },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            get: {
              responses: { '200': { description: 'missing from backend' } },
            },
          },
        },
      }),
    );

    const result = validateAspNetAgainstContract(contract, [route], [request, response]);
    expect(result.openApiAlignment).toMatchObject({
      truePositives: 1,
      falsePositives: 0,
      falseNegatives: 1,
      openApiOperations: 2,
      backendOperations: 1,
    });
    expect(result.findings.some((finding) => finding.ruleId === 'OPENAPI_OPERATION_UNMATCHED_IN_BACKEND')).toBe(true);
    expect(result.findings.some((finding) => finding.description.includes('maxLength 80'))).toBe(true);
    expect(result.findings.some((finding) => finding.description.includes('missing OpenAPI field "secret"'))).toBe(true);
    expect(result.findings.some((finding) => finding.description.includes('declares "nickname"'))).toBe(true);
    expect(result.findings.some((finding) => finding.ruleId === 'BACKEND_UNRESOLVED_METADATA' && finding.description.includes('state'))).toBe(true);
    expect(result.findings.some((finding) => finding.description.includes('name') && finding.ruleId === 'BACKEND_RESPONSE_DTO_MISMATCH')).toBe(false);
    expect(result.fieldRelationships.truePositives).toBeGreaterThan(0);
    expect(result.fieldRelationships.falseNegatives).toBeGreaterThan(0);
    expect(result.fieldRelationships.unresolved).toBeGreaterThan(0);
  });

  it('treats an OpenAPI integer-or-string schema as compatible with a C# number', () => {
    const dto: ExtractedRouteDto = {
      name: 'Page',
      role: 'response',
      file: 'Page.cs',
      line: 1,
      column: 1,
      declaredBy: 'type-annotation',
      shape: 'object',
      fields: [
        {
          name: 'page',
          typeText: 'int',
          kind: 'number',
          required: true,
          nullable: false,
          requiredSource: 'positional-no-default',
          jsonNameSource: 'camelCase-default',
        },
      ],
    };
    const route: ExtractedBackendRoute = {
      id: 'page',
      framework: 'aspnet-core',
      method: 'GET',
      rawPath: '/api/page',
      canonicalPath: '/api/page',
      controllerName: 'MinimalApi',
      handlerName: 'GetPage',
      file: 'Page.cs',
      line: 2,
      column: 1,
      provenance: 'observed',
      confidence: 'high',
      routeParams: [],
      guards: [],
      authMetadata: [],
      swaggerTags: [],
      responseDto: dto,
      serviceDependencies: [],
      evidence: ['roslyn-minimal'],
    };
    const contract = parseOpenApi(
      JSON.stringify({
        openapi: '3.1.0',
        info: { title: 'Page', version: '1.0.0' },
        paths: {
          '/api/page': {
            get: {
              responses: {
                '200': {
                  description: 'ok',
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        required: ['page'],
                        properties: {
                          page: { type: ['integer', 'string'], format: 'int32' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    );
    const result = validateAspNetAgainstContract(contract, [route], [dto]);
    expect(result.fieldRelationships).toMatchObject({ truePositives: 1, falsePositives: 0, falseNegatives: 0, unresolved: 0 });
    expect(result.findings.filter((finding) => finding.severity === 'error')).toHaveLength(0);
  });
});
