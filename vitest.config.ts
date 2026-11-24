import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@fssync/openapi': path.join(root, 'packages/openapi/src/index.ts'),
      '@fssync/react-analyzer': path.join(root, 'packages/react-analyzer/src/index.ts'),
      '@fssync/core': path.join(root, 'packages/core/src/index.ts'),
      '@fssync/reporter': path.join(root, 'packages/reporter/src/index.ts'),
      '@fssync/graph': path.join(root, 'packages/graph/src/index.ts'),
      '@fssync/context': path.join(root, 'packages/context/src/index.ts'),
      '@fssync/eval': path.join(root, 'packages/eval/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['**/dist/**', '**/node_modules/**', 'fixtures/**'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
