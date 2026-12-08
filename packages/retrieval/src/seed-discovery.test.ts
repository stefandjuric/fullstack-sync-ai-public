import type { ProjectGraphSnapshot } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import { discoverSeeds } from './seed-discovery.js';

function snapshot(nodes: ProjectGraphSnapshot['nodes'], edges: ProjectGraphSnapshot['edges'] = []): ProjectGraphSnapshot {
  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 1,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    linkedCalls: 0,
    nodes,
    edges,
    diagnostics: [],
    omissions: [],
    diagnosticCounts: {
      'framework-boundary': 0,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 0,
      unknown: 0,
    },
  };
}

describe('discoverSeeds (F8.18 / F8.19)', () => {
  const snap = snapshot(
    [
      {
        id: 'component:apps/web/src/features/explore/ExplorePage.tsx:1:1:ExplorePage',
        type: 'REACT_COMPONENT',
        name: 'ExplorePage',
        filePath: 'apps/web/src/features/explore/ExplorePage.tsx',
      },
      {
        id: 'backend:endpoint:login',
        type: 'FUNCTION',
        name: 'MinimalApi.Login',
        filePath: 'apps/api/Demo.Api/Features/Identity/IdentityEndpoints.cs',
        metadata: {
          role: 'endpoint',
          method: 'POST',
          path: '/api/auth/login',
          framework: 'aspnet-core',
        },
      },
      {
        id: 'function:apps/api/.../CategoryEndpoints.cs:MinimalApi.Update',
        type: 'FUNCTION',
        name: 'MinimalApi.Update',
        filePath: 'apps/api/Demo.Api/Features/Categories/CategoryEndpoints.cs',
      },
      {
        id: 'function:apps/api/.../BookmarkEndpoints.cs:MinimalApi.Remove',
        type: 'FUNCTION',
        name: 'MinimalApi.Remove',
        filePath: 'apps/api/Demo.Api/Features/Bookmarks/BookmarkEndpoints.cs',
      },
      {
        id: 'function:apps/api/.../CardBookmarkEndpoints.cs:MinimalApi.Remove',
        type: 'FUNCTION',
        name: 'MinimalApi.Remove',
        filePath: 'apps/api/Demo.Api/Features/Bookmarks/CardBookmarkEndpoints.cs',
      },
      {
        id: 'operation:POST /api/auth/login',
        type: 'API_OPERATION',
        name: 'POST /api/auth/login',
        metadata: { method: 'POST', path: '/api/auth/login' },
      },
      {
        id: 'operation:GET /api/example/preferences',
        type: 'API_OPERATION',
        name: 'GET /api/example/preferences',
        metadata: { method: 'GET', path: '/api/example/preferences' },
      },
      {
        id: 'operation:DELETE /api/example/bookmarks/{contentId}',
        type: 'API_OPERATION',
        name: 'DELETE /api/example/bookmarks/{contentId}',
        metadata: { method: 'DELETE', path: '/api/example/bookmarks/{contentId}' },
      },
    ],
    [
      {
        source: 'backend:endpoint:login',
        target: 'operation:POST /api/auth/login',
        type: 'DEPENDS_ON',
        confidence: 'high',
      },
    ],
  );

  it('discovers React, qualified C#, and API path seeds from natural language (F8.18 path)', () => {
    const report = discoverSeeds({
      snapshot: snap,
      query:
        'ExplorePage login flow using MinimalApi.Login and POST /api/auth/login across frontend and backend',
      maxAcceptedSeeds: 8,
      selectionPolicy: 'f818-quotas',
      enableApiAnchoring: false,
    });

    expect(report.performed).toBe(true);
    expect(report.version).toBe('1.1.0');
    expect(report.acceptedSeedNodeIds).toContain(
      'component:apps/web/src/features/explore/ExplorePage.tsx:1:1:ExplorePage',
    );
    expect(report.acceptedSeedNodeIds).toContain('backend:endpoint:login');
    expect(report.acceptedSeedNodeIds).toContain('operation:POST /api/auth/login');
  });

  it('does not silently accept ambiguous duplicate symbol names', () => {
    const report = discoverSeeds({
      snapshot: snap,
      query: 'MinimalApi.Remove bookmark endpoints',
      maxAcceptedSeeds: 8,
      minAcceptScore: 8,
      selectionPolicy: 'f818-quotas',
    });

    const removes = report.allCandidates.filter((c) => c.name === 'MinimalApi.Remove');
    expect(removes.length).toBe(2);
    expect(removes.every((c) => c.confidence === 'ambiguous' || !c.accepted)).toBe(true);
    expect(report.acceptedSeedNodeIds.some((id) => id.includes('MinimalApi.Remove'))).toBe(false);
  });

  it('keeps explicit seeds authoritative and skips NL auto-accept', () => {
    const explicitId =
      'component:apps/web/src/features/explore/ExplorePage.tsx:1:1:ExplorePage';
    const report = discoverSeeds({
      snapshot: snap,
      query: 'MinimalApi.Login POST /api/auth/login',
      explicitSeedsSupplied: true,
      explicitResolvedNodeIds: [explicitId],
    });

    expect(report.explicitSeedsAuthoritative).toBe(true);
    expect(report.acceptedSeedNodeIds).toEqual([explicitId]);
  });

  it('budget-aware selection demotes weak Update token matches', () => {
    const report = discoverSeeds({
      snapshot: snap,
      query: 'User preferences retrieval/update across frontend and backend',
      selectionPolicy: 'budget-aware',
      enableApiAnchoring: false,
      characterBudget: 8000,
      maxAcceptedSeeds: 8,
    });

    const weakUpdate = report.allCandidates.find((c) => c.name === 'MinimalApi.Update');
    expect(weakUpdate?.accepted).not.toBe(true);
  });

  it('API anchoring retrieves preferences operation without exact path literal', () => {
    const report = discoverSeeds({
      snapshot: snap,
      query: 'User preferences retrieval update across frontend and backend',
      selectionPolicy: 'f818-quotas',
      enableApiAnchoring: true,
      maxAcceptedSeeds: 8,
    });

    expect(report.acceptedSeedNodeIds).toContain('operation:GET /api/example/preferences');
    const pref = report.allCandidates.find((c) => c.nodeId === 'operation:GET /api/example/preferences');
    expect(pref?.discoveryMethod).toBe('api-path-segment');
  });

  it('combined mode anchors login operation via endpoint route metadata', () => {
    const report = discoverSeeds({
      snapshot: snap,
      query: 'Auth store login endpoint and user-scoped cache keys',
      selectionPolicy: 'budget-aware',
      enableApiAnchoring: true,
      characterBudget: 16000,
      maxAcceptedSeeds: 8,
    });

    expect(report.acceptedSeedNodeIds).toContain('operation:POST /api/auth/login');
    expect(report.diversity.operationAccepted).toBeGreaterThanOrEqual(1);
  });

  it('budget-aware caps seed count at tight budgets', () => {
    const report = discoverSeeds({
      snapshot: snap,
      query: 'ExplorePage MinimalApi.Login POST /api/auth/login bookmarks preferences',
      selectionPolicy: 'budget-aware',
      enableApiAnchoring: true,
      characterBudget: 8000,
      maxAcceptedSeeds: 8,
    });

    expect(report.acceptedSeedNodeIds.length).toBeLessThanOrEqual(3);
    expect(report.limits.seedCostBudgetChars).toBe(Math.floor(8000 * 0.35));
  });
});
