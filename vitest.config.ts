import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));
// Heavy ts-morph type-checker and multi-process stdio MCP tests oversubscribe
// CPU and disk I/O above 2 workers. Bounding workers to at most 2 prevents
// cross-worker contention timeouts without globally raising testTimeout.
const boundedMaxWorkers = Math.max(1, Math.min(2, Math.floor(os.availableParallelism() / 2)));

export default defineConfig({
  resolve: {
    alias: {
      '@fssync/openapi': path.join(root, 'packages/openapi/src/index.ts'),
      '@fssync/react-analyzer': path.join(root, 'packages/react-analyzer/src/index.ts'),
      '@fssync/core': path.join(root, 'packages/core/src/index.ts'),
      '@fssync/reporter': path.join(root, 'packages/reporter/src/index.ts'),
      '@fssync/graph': path.join(root, 'packages/graph/src/index.ts'),
      '@fssync/context/complete-file': path.join(root, 'packages/context/src/complete-file-context.ts'),
      '@fssync/context': path.join(root, 'packages/context/src/index.ts'),
      '@fssync/retrieval/graph-first': path.join(root, 'packages/retrieval/src/hybrid-graph-first.ts'),
      '@fssync/retrieval': path.join(root, 'packages/retrieval/src/index.ts'),
      '@fssync/eval': path.join(root, 'packages/eval/src/index.ts'),
      '@fssync/docs': path.join(root, 'packages/docs/src/index.ts'),
      '@fssync/intelligence': path.join(root, 'packages/intelligence/src/index.ts'),
      '@fssync/test-intelligence': path.join(root, 'packages/test-intelligence/src/index.ts'),
      '@fssync/test-execution/passive': path.join(root, 'packages/test-execution/src/passive.ts'),
      '@fssync/test-execution': path.join(root, 'packages/test-execution/src/index.ts'),
      // Research-only: reuse already-present MCP SDK from apps/mcp-server (no new production dep).
      '@modelcontextprotocol/client': path.join(
        root,
        'apps/mcp-server/node_modules/@modelcontextprotocol/client',
      ),
      '@modelcontextprotocol/server': path.join(
        root,
        'apps/mcp-server/node_modules/@modelcontextprotocol/server',
      ),
      '@fssync/research-external-mcp': path.join(root, 'tools/research/external-mcp/src'),
      zod: path.join(root, 'apps/mcp-server/node_modules/zod'),
    },
  },
  test: {
    environment: 'node',
    include: [
      'packages/**/*.test.ts',
      'apps/**/*.test.ts',
      'tests/**/*.test.ts',
      'tools/release-export/**/*.test.ts',
      'tools/research/external-mcp/**/*.test.ts',
      'scripts/**/*.test.ts',
    ],
    exclude: ['**/dist/**', '**/node_modules/**', 'fixtures/**'],
    maxWorkers: boundedMaxWorkers,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
