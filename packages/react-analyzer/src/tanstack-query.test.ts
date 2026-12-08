import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeTanStackQuery, matchQueryKeyPrefix } from './tanstack-query.js';

const tempDirs: string[] = [];

function makeFrontendFixture(files: Record<string, string>): { root: string; webRoot: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-tanstack-test-'));
  tempDirs.push(root);
  const webRoot = path.join(root, 'web');
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return { root, webRoot };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('analyzeTanStackQuery (F8.5)', () => {
  it('covers all 8 scenarios: factories, prefix matching, direct setQueryData, missing invalidation warning, dynamic keys, multiple queries, unrelated keys, and opaque helpers', () => {
    const { root, webRoot } = makeFrontendFixture({
      'web/src/keys.ts': `
        export const orderKeys = {
          all: ['orders'] as const,
          list: () => [...orderKeys.all, 'list'] as const,
          detail: (id: string) => [...orderKeys.all, 'detail', id] as const,
        };
        export const userKeys = {
          all: ['users'] as const,
        };
      `,
      'web/src/hooks.ts': `
        import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
        import { orderKeys, userKeys } from './keys';

        async function fetchOrders() { return fetch('/api/orders'); }
        async function fetchOrder(id: string) { return fetch(\`/api/orders/\${id}\`); }
        async function fetchUsers() { return fetch('/api/users'); }

        // Multiple dependent queries via key factory
        export function useOrdersList() {
          return useQuery({ queryKey: orderKeys.list(), queryFn: fetchOrders });
        }
        export function useOrderDetail(id: string) {
          return useQuery({ queryKey: orderKeys.detail(id), queryFn: () => fetchOrder(id) });
        }
        // Unrelated cache key
        export function useUsersList() {
          return useQuery({ queryKey: userKeys.all, queryFn: fetchUsers });
        }
        // Dynamic query key
        export function useDynamicQuery(dynamicRoot: string) {
          return useQuery({ queryKey: [dynamicRoot, 'x'], queryFn: fetchOrders });
        }

        // 1. Correct prefix invalidation (matches BOTH list and detail, NOT users)
        export function useCreateOrderWithInvalidation() {
          const queryClient = useQueryClient();
          return useMutation({
            mutationFn: (body: { title: string }) => fetch('/api/orders', { method: 'POST', body: JSON.stringify(body) }),
            onSuccess: () => {
              queryClient.invalidateQueries({ queryKey: orderKeys.all });
            },
          });
        }

        // 2. Missing invalidation candidate (should warn!)
        export function useDeleteOrderMissingInvalidation() {
          return useMutation({
            mutationFn: (id: string) => fetch(\`/api/orders/\${id}\`, { method: 'DELETE' }),
          });
        }

        // 3. Direct cache update via setQueryData (should NOT warn!)
        export function usePatchOrderDirectCache() {
          const queryClient = useQueryClient();
          return useMutation({
            mutationFn: (id: string) => fetch(\`/api/orders/\${id}\`, { method: 'PATCH' }),
            onSuccess: (updated, id) => {
              const prev = queryClient.getQueryData(orderKeys.detail(id));
              void prev;
              queryClient.setQueryData(orderKeys.detail(id), updated);
            },
          });
        }

        // 4. Ambiguous / opaque onSuccess callback (should NOT false-positive warn!)
        function customRefreshHelper() {}
        export function useArchiveOrderOpaqueCallback() {
          return useMutation({
            mutationFn: (id: string) => fetch(\`/api/orders/\${id}\`, { method: 'DELETE' }),
            onSuccess: customRefreshHelper,
          });
        }

        // 5. Dynamic invalidation key (should emit TANSTACK_AMBIGUOUS_INVALIDATION)
        export function useDynamicInvalidation(keyExpr: string) {
          const queryClient = useQueryClient();
          return useMutation({
            mutationFn: () => fetch('/api/misc', { method: 'POST' }),
            onSuccess: () => {
              queryClient.invalidateQueries({ queryKey: [keyExpr] });
            },
          });
        }
      `,
    });

    const result = analyzeTanStackQuery({ projectRoot: root, frontendRoot: webRoot });

    expect(result.detected).toBe(true);
    expect(result.factories.map((f) => f.name)).toEqual(['orderKeys', 'userKeys']);
    expect(result.queries).toHaveLength(4);
    expect(result.mutations).toHaveLength(5);

    // Prefix invalidation from orderKeys.all -> matches list AND detail, NOT users or dynamic
    const createMut = result.mutations.find((m) => m.enclosingSymbol === 'useCreateOrderWithInvalidation')!;
    const createLinks = result.invalidationLinks.filter((l) => l.mutationId === createMut.id);
    expect(createLinks).toHaveLength(2);
    expect(createLinks.map((l) => l.queryKey).sort()).toEqual([
      '["orders","detail","{id}"]',
      '["orders","list"]',
    ]);
    expect(createLinks.every((l) => l.matchKind === 'prefix')).toBe(true);

    // Direct cache update via setQueryData + getQueryData
    const patchMut = result.mutations.find((m) => m.enclosingSymbol === 'usePatchOrderDirectCache')!;
    expect(patchMut.cacheEffects.map((e) => e.kind).sort()).toEqual(['getQueryData', 'setQueryData']);

    // Missing invalidation candidate warning emitted ONLY for useDeleteOrderMissingInvalidation
    const missingWarnings = result.diagnostics.filter(
      (d) => d.code === 'TANSTACK_MISSING_INVALIDATION_CANDIDATE',
    );
    expect(missingWarnings).toHaveLength(1);
    expect(missingWarnings[0]!.severity).toBe('warning');
    expect(missingWarnings[0]!.message).toContain('useDeleteOrderMissingInvalidation');

    // Dynamic query key & ambiguous invalidation explicitly flagged
    expect(result.diagnostics.some((d) => d.code === 'TANSTACK_DYNAMIC_QUERY_KEY')).toBe(true);
    expect(result.diagnostics.some((d) => d.code === 'TANSTACK_AMBIGUOUS_INVALIDATION')).toBe(true);
  });

  it('matches exact and prefix query keys deterministically and rejects unrelated or dynamic keys', () => {
    const ordersAll = {
      segments: ['orders'],
      staticPrefix: ['orders'],
      canonicalKey: '["orders"]',
      dynamic: false,
      provenance: 'observed' as const,
      rawText: "['orders']",
    };
    const ordersDetail = {
      segments: ['orders', 'detail', '{id}'],
      staticPrefix: ['orders', 'detail'],
      canonicalKey: '["orders","detail","{id}"]',
      dynamic: false,
      provenance: 'inferred' as const,
      rawText: "['orders', 'detail', id]",
    };
    const usersAll = {
      segments: ['users'],
      staticPrefix: ['users'],
      canonicalKey: '["users"]',
      dynamic: false,
      provenance: 'observed' as const,
      rawText: "['users']",
    };
    const dyn = {
      segments: [],
      staticPrefix: [],
      canonicalKey: 'dynamic:[x]',
      dynamic: true,
      provenance: 'unresolved' as const,
      rawText: '[x]',
    };

    expect(matchQueryKeyPrefix(ordersAll, ordersAll)).toBe('exact');
    expect(matchQueryKeyPrefix(ordersAll, ordersDetail)).toBe('prefix');
    expect(matchQueryKeyPrefix(ordersAll, usersAll)).toBeNull();
    expect(matchQueryKeyPrefix(dyn, ordersDetail)).toBeNull();
    expect(matchQueryKeyPrefix(ordersAll, dyn)).toBeNull();
  });
});
