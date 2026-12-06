import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeNestJsBackend } from './nestjs.js';

const tempDirs: string[] = [];

function makeTempNestRepo(files: Record<string, string>): { root: string; apiRoot: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-nest-test-'));
  tempDirs.push(root);
  const apiRoot = path.join(root, 'apps/api');
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return { root, apiRoot };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('analyzeNestJsBackend (F8.2)', () => {
  it('extracts multi-module controllers, routes, DTOs, guards, validation/swagger decorators, and DI services', () => {
    const { root, apiRoot } = makeTempNestRepo({
      'apps/api/tsconfig.json': JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          noEmit: true,
        },
        include: ['src/**/*'],
      }),
      'apps/api/src/main.ts': `
        async function bootstrap() {
          const app: any = {};
          app.setGlobalPrefix('api');
        }
        void bootstrap();
      `,
      'apps/api/src/orders/dto/order.dto.ts': `
        export enum OrderStatus {
          DRAFT = 'draft',
          PAID = 'paid',
        }
        export class CreateOrderDto {
          @IsString()
          @ApiProperty()
          title!: string;

          @IsNumber()
          amount!: number;

          @IsOptional()
          @IsEnum(OrderStatus)
          @ApiPropertyOptional()
          status?: OrderStatus;
        }
        export class OrderFilterDto {
          @IsOptional()
          @IsString()
          search?: string;
        }
        export class OrderResponseDto {
          id!: string;
          title!: string;
          amount!: number;
        }
      `,
      'apps/api/src/orders/orders.service.ts': `
        import { CreateOrderDto, OrderResponseDto } from './dto/order.dto';
        @Injectable()
        export class AuditService {
          record(msg: string): void { void msg; }
        }
        @Injectable()
        export class OrdersService {
          constructor(private readonly audit: AuditService) {}
          create(dto: CreateOrderDto): Promise<OrderResponseDto> {
            this.audit.record(dto.title);
            return Promise.resolve({ id: '1', title: dto.title, amount: dto.amount });
          }
          findOne(id: string): Promise<OrderResponseDto> {
            return Promise.resolve({ id, title: 'x', amount: 10 });
          }
        }
      `,
      'apps/api/src/orders/orders.controller.ts': `
        import { CreateOrderDto, OrderFilterDto, OrderResponseDto } from './dto/order.dto';
        import { OrdersService } from './orders.service';

        @ApiTags('orders')
        @UseGuards(JwtAuthGuard)
        @Controller('orders')
        export class OrdersController {
          constructor(
            private readonly ordersService: OrdersService,
            @Inject('METRICS_CLIENT') private readonly metrics: MetricsClient,
          ) {}

          @Get(':id')
          @ApiOperation({ summary: 'Fetch one order' })
          @ApiOkResponse({ type: OrderResponseDto })
          getOrder(@Param('id') id: string, @Query() filter: OrderFilterDto): Promise<OrderResponseDto> {
            void filter;
            void this.metrics;
            return this.ordersService.findOne(id);
          }

          @Post()
          @UseGuards(RolesGuard)
          @Roles('admin')
          createOrder(@Body() dto: CreateOrderDto): Promise<OrderResponseDto> {
            return this.ordersService.create(dto);
          }
        }
      `,
      'apps/api/src/orders/orders.module.ts': `
        import { OrdersController } from './orders.controller';
        import { AuditService, OrdersService } from './orders.service';
        @Module({
          controllers: [OrdersController],
          providers: [OrdersService, AuditService],
          exports: [OrdersService],
        })
        export class OrdersModule {}
      `,
      'apps/api/src/app.module.ts': `
        import { OrdersModule } from './orders/orders.module';
        @Module({
          imports: [OrdersModule],
        })
        export class AppModule {}
      `,
    });

    const result = analyzeNestJsBackend({ projectRoot: root, backendRoot: apiRoot });

    expect(result.globalPrefix).toBe('api');
    expect(result.modules.map((m) => m.name)).toEqual(['AppModule', 'OrdersModule']);
    expect(result.services.map((s) => s.name)).toEqual(['AuditService', 'OrdersService']);
    expect(result.controllers).toHaveLength(1);
    expect(result.controllers[0]!.guards).toEqual(['JwtAuthGuard']);
    expect(result.controllers[0]!.injectedDependencies.map((d) => d.serviceName)).toEqual([
      'OrdersService',
      'MetricsClient',
    ]);
    expect(result.controllers[0]!.injectedDependencies[1]!.declaredBy).toBe('inject-decorator');

    const getEp = result.endpoints.find((e) => e.handlerName === 'getOrder')!;
    expect(getEp.httpMethod).toBe('GET');
    expect(getEp.canonicalPath).toBe('/api/orders/{id}');
    expect(getEp.provenance).toBe('inferred'); // includes globalPrefix
    expect(getEp.routeParams).toEqual(['id']);
    expect(getEp.swaggerTags).toEqual(['orders']);
    expect(getEp.swaggerOperationSummary).toBe('Fetch one order');
    expect(getEp.queryDto?.name).toBe('OrderFilterDto');
    expect(getEp.responseDto?.name).toBe('OrderResponseDto');
    expect(getEp.responseDto?.declaredBy).toBe('swagger-decorator');
    expect(getEp.serviceCalls).toHaveLength(1);
    expect(getEp.serviceCalls[0]!.serviceName).toBe('OrdersService');
    expect(getEp.serviceCalls[0]!.methodName).toBe('findOne');

    const postEp = result.endpoints.find((e) => e.handlerName === 'createOrder')!;
    expect(postEp.httpMethod).toBe('POST');
    expect(postEp.canonicalPath).toBe('/api/orders');
    expect(postEp.guards).toEqual(['JwtAuthGuard', 'RolesGuard']);
    expect(postEp.authMetadata).toEqual(['Roles(admin)']);
    expect(postEp.requestBodyDto?.name).toBe('CreateOrderDto');
    const statusField = postEp.requestBodyDto?.fields.find((f) => f.name === 'status');
    expect(statusField?.required).toBe(false);
    expect(statusField?.kind).toBe('enum');
    expect(statusField?.enumValues).toEqual(['draft', 'paid']);
    expect(statusField?.validationDecorators).toContain('IsEnum');
    expect(statusField?.swaggerDeclared).toBe(true);
  });

  it('reports dynamic routes, @All(), untyped @Body(), and dynamic factory providers explicitly without guessing', () => {
    const { root, apiRoot } = makeTempNestRepo({
      'apps/api/src/dynamic.controller.ts': `
        function computeSegment() { return 'secret'; }
        @Controller('dyn')
        export class DynamicController {
          constructor(@Inject(computeSegment()) private readonly x: unknown) { void this.x; }

          @Get(computeSegment())
          dynamicRoute() { return {}; }

          @All('wildcard')
          wildcardRoute() { return {}; }

          @Post('untyped')
          untypedBody(@Body() payload: any) { return payload; }
        }
        @Module({
          controllers: [DynamicController],
          providers: [{ provide: 'DYN', useFactory: () => ({}) }],
        })
        export class DynModule {}
      `,
    });

    const result = analyzeNestJsBackend({ projectRoot: root, backendRoot: apiRoot });

    const codes = result.diagnostics.map((d) => d.code);
    expect(codes).toContain('NEST_DYNAMIC_ROUTE_DECORATOR');
    expect(codes).toContain('NEST_UNSUPPORTED_ALL_DECORATOR');
    expect(codes).toContain('NEST_UNTYPED_DTO_PARAMETER');
    expect(codes).toContain('NEST_DYNAMIC_INJECT_TOKEN');
    expect(codes).toContain('NEST_DYNAMIC_FACTORY_PROVIDER');

    const dynEp = result.endpoints.find((e) => e.handlerName === 'dynamicRoute')!;
    expect(dynEp.provenance).toBe('unresolved');
    expect(dynEp.canonicalPath).toBeNull();

    const wildEp = result.endpoints.find((e) => e.handlerName === 'wildcardRoute')!;
    expect(wildEp.provenance).toBe('unresolved');
    expect(wildEp.httpMethod).toBeNull();
  });
});
