import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterEach, describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverEntry = path.resolve(here, '..', 'dist', 'main.js');
const tempDirs: string[] = [];

function createCrossLayerFixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-f8-'));
  tempDirs.push(dir);
  const files: Record<string, string> = {
    'fssync.config.json': JSON.stringify({
      frontend: { root: './web', tsconfig: './web/tsconfig.json' },
      backend: { openapi: './openapi.json', root: './api', framework: 'nestjs' },
    }),
    'openapi.json': JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'MCP Cross-Layer', version: '1.0.0' },
      paths: {
        '/api/items': {
          get: { responses: { '200': { description: 'ok' } } },
          post: {
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['name'],
                    properties: { name: { type: 'string' } },
                  },
                },
              },
            },
            responses: { '201': { description: 'created' } },
          },
        },
      },
    }),
    'api/package.json': JSON.stringify({
      name: 'api',
      dependencies: { '@nestjs/common': '^11.0.0' },
    }),
    'api/src/items.dto.ts': `export class CreateItemDto { name!: string; }\n`,
    'api/src/items.service.ts': `
      import { CreateItemDto } from './items.dto';
      @Injectable()
      export class ItemsService {
        create(dto: CreateItemDto) { return dto; }
        list() { return []; }
      }
    `,
    'api/src/items.controller.ts': `
      import { CreateItemDto } from './items.dto';
      import { ItemsService } from './items.service';
      @Controller('api/items')
      export class ItemsController {
        constructor(private readonly items: ItemsService) {}
        @Get()
        list() { return this.items.list(); }
        @Post()
        create(@Body() dto: CreateItemDto) { return this.items.create(dto); }
      }
    `,
    'web/package.json': JSON.stringify({
      name: 'web',
      dependencies: { react: '^19.0.0', '@tanstack/react-query': '^5.0.0' },
      devDependencies: { typescript: '^5.9.0' },
    }),
    'web/tsconfig.json': JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx', strict: true, noEmit: true },
      include: ['src/**/*'],
    }),
    'web/src/ItemsPage.tsx': `
      import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
      export const itemKeys = { all: ['items'] as const };
      export function listItems() { return fetch('/api/items'); }
      export function createItem(name: string) {
        return fetch('/api/items', { method: 'POST', body: JSON.stringify({ name }) });
      }
      export function useItems() {
        return useQuery({ queryKey: itemKeys.all, queryFn: listItems });
      }
      export function useCreateItem() {
        const qc = useQueryClient();
        return useMutation({
          mutationFn: createItem,
          onSuccess: () => { qc.invalidateQueries({ queryKey: itemKeys.all }); },
        });
      }
      export function ItemsPage() {
        void useItems();
        void useCreateItem();
        return <div />;
      }
    `,
  };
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

describe('MCP built stdio cross-layer framework integration (Phase H)', () => {
  it('preserves 7 stable tools, exposes cross-layer graph/impact, and invalidates cache on backend edits', async () => {
    const proj = createCrossLayerFixture();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverEntry],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'f8-mcp-test', version: '0.1.0' });
    await client.connect(transport);
    try {
      const tools = await client.listTools();
      expect(tools.tools).toHaveLength(19);

      const gRes = await client.callTool({
        name: 'get_dependency_graph',
        arguments: { projectPath: proj, nodeLimit: 100, edgeLimit: 100 },
      });
      expect(gRes.isError).toBeFalsy();
      const gJson = JSON.parse((gRes.content as Array<{ text: string }>)[0]!.text) as {
        cached: boolean;
        frameworkCoverage?: { backendFramework: string; tanstackDetected: boolean; unifiedOperations: number };
        nodes: Array<{ id: string; type: string; name: string }>;
      };
      expect(gJson.cached).toBe(false);
      expect(gJson.frameworkCoverage?.backendFramework).toBe('nestjs');
      expect(gJson.frameworkCoverage?.tanstackDetected).toBe(true);
      expect(gJson.frameworkCoverage?.unifiedOperations).toBeGreaterThanOrEqual(2);

      const dtoNode = gJson.nodes.find((n) => n.type === 'DTO' && n.name === 'CreateItemDto')!;
      expect(dtoNode).toBeDefined();

      // Cross-layer impact from backend NestJS DTO -> frontend ItemsPage
      const iRes = await client.callTool({
        name: 'get_change_impact',
        arguments: { projectPath: proj, nodeId: dtoNode.id, relation: 'semantic', maxDepth: 10 },
      });
      expect(iRes.isError).toBeFalsy();
      const iJson = JSON.parse((iRes.content as Array<{ text: string }>)[0]!.text) as {
        found: boolean;
        impacted: Array<{ name: string }>;
      };
      expect(iJson.found).toBe(true);
      expect(iJson.impacted.map((i) => i.name)).toContain('ItemsPage');

      // Second call uses cache (`cached: true`)
      const gCached = JSON.parse(
        (
          (
            await client.callTool({
              name: 'get_dependency_graph',
              arguments: { projectPath: proj, nodeLimit: 10, edgeLimit: 10 },
            })
          ).content as Array<{ text: string }>
        )[0]!.text,
      ) as { cached: boolean };
      expect(gCached.cached).toBe(true);

      // Mutate backend NestJS file -> cache MUST invalidate (`cached: false`)
      const dtoFile = path.join(proj, 'api/src/items.dto.ts');
      fs.writeFileSync(dtoFile, 'export class CreateItemDto { name!: string; priority?: number; }\n');
      const gRefreshed = JSON.parse(
        (
          (
            await client.callTool({
              name: 'get_dependency_graph',
              arguments: { projectPath: proj, nodeLimit: 10, edgeLimit: 10 },
            })
          ).content as Array<{ text: string }>
        )[0]!.text,
      ) as { cached: boolean };
      expect(gRefreshed.cached).toBe(false);
    } finally {
      await client.close();
    }
  });
});
