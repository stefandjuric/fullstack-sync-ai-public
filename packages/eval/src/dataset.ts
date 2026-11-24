import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { DIAGNOSTIC_CLASSIFICATIONS, EDGE_TYPES, IMPACT_RELATIONS } from '@fssync/core';
import { TASK_DIRECTIONS } from '@fssync/context';
import { parseOpenApi } from '@fssync/openapi';
import { z } from 'zod';
import {
  EVAL_DATASET_VERSION,
  LABEL_PROVENANCE_KINDS,
  RELEVANCE_UNIT_KINDS,
  type CheckpointVerification,
  type EvalDataset,
  type EvalTask,
} from './types.js';
import {
  behaviorUnit,
  diagnosticUnit,
  fileUnit,
  operationUnit,
  symbolUnit,
  unitKindOf,
} from './units.js';

export class EvalDatasetError extends Error {
  override readonly name = 'EvalDatasetError';

  constructor(message: string) {
    super(message);
  }
}

const labeledUnitSchema = z.object({
  unitId: z.string().min(1),
  kind: z.enum(RELEVANCE_UNIT_KINDS),
  provenance: z.enum(LABEL_PROVENANCE_KINDS),
  basis: z.string().min(1),
});

const irrelevantUnitSchema = z.object({
  unitId: z.string().min(1),
  kind: z.enum(RELEVANCE_UNIT_KINDS),
  basis: z.string().min(1),
});

const symbolSeedSchema = z.union([
  z.string().min(1),
  z.object({
    name: z.string().min(1),
    file: z.string().min(1).optional(),
  }),
]);

const operationSeedSchema = z.union([
  z.string().min(1),
  z.object({
    method: z.string().min(1),
    path: z.string().min(1),
  }),
]);

const taskQuerySchema = z.object({
  description: z.string().optional(),
  nodeIds: z.array(z.string().min(1)).optional(),
  symbols: z.array(symbolSeedSchema).optional(),
  files: z.array(z.string().min(1)).optional(),
  operations: z.array(operationSeedSchema).optional(),
  direction: z.enum(TASK_DIRECTIONS),
  maxDepth: z.number().int().min(1).max(20),
  relation: z.enum(IMPACT_RELATIONS),
  edgeType: z.enum(EDGE_TYPES).optional(),
  classifications: z.array(z.enum(DIAGNOSTIC_CLASSIFICATIONS)).optional(),
});

const evalTaskSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().min(1),
  query: taskQuerySchema,
  relevant: z.array(labeledUnitSchema),
  candidates: z.array(labeledUnitSchema),
  irrelevant: z.array(irrelevantUnitSchema),
  incompleteLabelsNote: z.string().min(1),
});

const recordedLiveSchema = z.object({
  recordedAt: z.string().min(1),
  server: z.string().min(1),
  taskId: z.string().min(1),
  seedInput: z.string().min(1),
  direction: z.enum(TASK_DIRECTIONS),
  relation: z.enum(IMPACT_RELATIONS),
  maxDepth: z.number().int().min(1),
  characterBudget: z.number().int().min(1),
  serializedCharacters: z.number().int().min(0),
  returnedNodes: z.number().int().min(0),
  budgetOmittedNodes: z.number().int().min(0),
  budgetOmittedRelationships: z.number().int().min(0),
  globalDiagnostics: z.number().int().min(0),
  taskScopedDiagnostics: z.number().int().min(0),
  returnedDiagnostics: z.number().int().min(0),
  returnedOperations: z.number().int().min(0),
  nodesBeyondDepth: z.number().int().min(0),
  descriptionUsedForRetrieval: z.literal(false),
  note: z.string().min(1),
});

export const evalDatasetSchema = z.object({
  datasetVersion: z.literal(EVAL_DATASET_VERSION),
  id: z.string().min(1),
  description: z.string().min(1),
  checkpoints: z.object({
    projectName: z.string().min(1),
    expectedCommit: z.string().regex(/^[0-9a-f]{40}$/),
    scannerBaseCommit: z.string().regex(/^[0-9a-f]{40}$/),
    openapiArtifact: z.object({
      description: z.string().min(1),
      expectedSha256: z.string().regex(/^[0-9a-f]{64}$/),
      expectedOperationCount: z.number().int().min(1),
      expectedOpenApiVersion: z.string().min(1),
    }),
  }),
  tasks: z.array(evalTaskSchema).min(1),
  recordedLiveEvidence: z.array(recordedLiveSchema),
});

export function validateEvalDataset(input: unknown): EvalDataset {
  const parsed = evalDatasetSchema.safeParse(input);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new EvalDatasetError(`Invalid evaluation dataset: ${details}`);
  }
  const dataset = parsed.data as EvalDataset;
  const seenTaskIds = new Set<string>();
  for (const task of dataset.tasks) {
    if (seenTaskIds.has(task.id)) {
      throw new EvalDatasetError(`Duplicate evaluation task id "${task.id}".`);
    }
    seenTaskIds.add(task.id);
    validateTask(task);
  }
  for (const live of dataset.recordedLiveEvidence) {
    if (!seenTaskIds.has(live.taskId)) {
      throw new EvalDatasetError(
        `Recorded live evidence references unknown task id "${live.taskId}".`,
      );
    }
  }
  return dataset;
}

function validateTask(task: EvalTask): void {
  const seedCount =
    (task.query.nodeIds?.length ?? 0) +
    (task.query.symbols?.length ?? 0) +
    (task.query.files?.length ?? 0) +
    (task.query.operations?.length ?? 0);
  if (seedCount === 0) {
    throw new EvalDatasetError(`Task "${task.id}" must declare at least one retrieval seed.`);
  }
  const seenRelevant = new Set<string>();
  for (const item of task.relevant) {
    if (item.provenance === 'candidate') {
      throw new EvalDatasetError(
        `Task "${task.id}" places candidate unit "${item.unitId}" in relevant labels. Keep unverified candidates in "candidates".`,
      );
    }
    assertUnitPrefix(task.id, item.unitId, item.kind);
    if (seenRelevant.has(item.unitId)) {
      throw new EvalDatasetError(`Task "${task.id}" has duplicate relevant unit "${item.unitId}".`);
    }
    seenRelevant.add(item.unitId);
  }
  const seenCandidates = new Set<string>();
  for (const item of task.candidates) {
    if (item.provenance !== 'candidate') {
      throw new EvalDatasetError(
        `Task "${task.id}" candidate "${item.unitId}" must use provenance "candidate".`,
      );
    }
    assertUnitPrefix(task.id, item.unitId, item.kind);
    if (seenRelevant.has(item.unitId) || seenCandidates.has(item.unitId)) {
      throw new EvalDatasetError(
        `Task "${task.id}" candidate "${item.unitId}" overlaps an existing label.`,
      );
    }
    seenCandidates.add(item.unitId);
  }
  const seenIrrelevant = new Set<string>();
  for (const item of task.irrelevant) {
    assertUnitPrefix(task.id, item.unitId, item.kind);
    if (
      seenRelevant.has(item.unitId) ||
      seenCandidates.has(item.unitId) ||
      seenIrrelevant.has(item.unitId)
    ) {
      throw new EvalDatasetError(
        `Task "${task.id}" irrelevant unit "${item.unitId}" overlaps another label.`,
      );
    }
    seenIrrelevant.add(item.unitId);
  }
}

function assertUnitPrefix(taskId: string, unitId: string, kind: string): void {
  const inferred = unitKindOf(unitId);
  if (inferred !== kind) {
    throw new EvalDatasetError(
      `Task "${taskId}" unit "${unitId}" has prefix "${inferred ?? 'none'}" but kind "${kind}".`,
    );
  }
}

export function verifyDatasetCheckpoints(
  dataset: EvalDataset,
  options: { projectRoot?: string; openapiPath: string },
): CheckpointVerification {
  const warnings: string[] = [];
  const openapiBytes = fs.readFileSync(options.openapiPath);
  const openapiSha256Actual = createHash('sha256').update(openapiBytes).digest('hex');
  const contract = parseOpenApi(openapiBytes.toString('utf8'));
  const openapiOperationCountActual = contract.operations.length;

  const openapiSha256Matches =
    openapiSha256Actual === dataset.checkpoints.openapiArtifact.expectedSha256;
  if (!openapiSha256Matches) {
    warnings.push(
      `OpenAPI SHA-256 mismatch: expected ${dataset.checkpoints.openapiArtifact.expectedSha256}, got ${openapiSha256Actual}.`,
    );
  }
  const openapiOperationCountMatches =
    openapiOperationCountActual === dataset.checkpoints.openapiArtifact.expectedOperationCount;
  if (!openapiOperationCountMatches) {
    warnings.push(
      `OpenAPI operation count mismatch: expected ${dataset.checkpoints.openapiArtifact.expectedOperationCount}, got ${openapiOperationCountActual}.`,
    );
  }

  let projectCommitActual: string | null = null;
  let projectCommitMatches: boolean | null = null;
  if (options.projectRoot) {
    try {
      projectCommitActual = execFileSync('git', ['-C', options.projectRoot, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim();
      projectCommitMatches = projectCommitActual === dataset.checkpoints.expectedCommit;
      if (!projectCommitMatches) {
        warnings.push(
          `Project commit mismatch: expected ${dataset.checkpoints.expectedCommit}, got ${projectCommitActual}.`,
        );
      }
    } catch {
      warnings.push('Could not read git HEAD for target project.');
    }
  }

  const verified =
    openapiSha256Matches &&
    openapiOperationCountMatches &&
    (projectCommitMatches === null || projectCommitMatches);

  return {
    projectCommitActual,
    projectCommitMatches,
    openapiSha256Actual,
    openapiSha256Matches,
    openapiOperationCountActual,
    openapiOperationCountMatches,
    verified,
    warnings,
  };
}

const EXPLORE_PAGE = 'apps/web/src/features/explore/ExplorePage.tsx';
const SAVED_PAGE = 'apps/web/src/features/bookmarks/SavedPage.tsx';
const SAVED_LIB = 'apps/web/src/features/bookmarks/savedLibrary.ts';
const PUBLIC_API = 'apps/web/src/api/publicContent.ts';
const HOME_FEED = 'apps/web/src/features/feed/homeFeed.ts';
const AUTH_STORE = 'apps/web/src/stores/auth.ts';
const AUTH_PAGES = 'apps/web/src/features/auth/AuthPages.tsx';
const GUARDS = 'apps/web/src/components/Guards.tsx';
const CONTENT_PAGE = 'apps/web/src/features/content/ContentPage.tsx';
const IDEA_PAGE = 'apps/web/src/features/content/IdeaPage.tsx';
const BOOKMARK_BTN = 'apps/web/src/components/BookmarkButton.tsx';
const BOOK_COVER = 'apps/web/src/components/BookCover.tsx';
const UI_FILE = 'apps/web/src/components/ui.tsx';
const APP_FILE = 'apps/web/src/App.tsx';

/**
 * Frozen versioned Synprivx evaluation dataset (v1.0.0).
 * Labels are derived independently from Synprivx source files, Vitest suites, and the Z2.7 OpenAPI contract.
 */
export const SYNPRIVX_EVAL_DATASET: EvalDataset = validateEvalDataset({
  datasetVersion: EVAL_DATASET_VERSION,
  id: 'synprivx-f6-2-v1',
  description:
    'Six independently labeled Synprivx tasks frozen at checkpoint 08c3d41 with Z2.7 OpenAPI contract (37 operations).',
  checkpoints: {
    projectName: 'synprivx',
    expectedCommit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    scannerBaseCommit: '445a6971e7fd63b607e34f547b9b59529122a408',
    openapiArtifact: {
      description: 'Z2.7 OpenAPI 3.1.1 artifact used by Z3.5 frontend',
      expectedSha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      expectedOperationCount: 37,
      expectedOpenApiVersion: '3.1.1',
    },
  },
  tasks: [
    {
      id: 'explore-search-pagination',
      title: 'Explore search and pagination',
      summary:
        'Trace ExplorePage feed, search, categories, auth gating, and pagination helpers from ExplorePage.',
      query: {
        description: 'Explore search, category filter, and pagination behavior',
        symbols: [{ name: 'ExplorePage', file: EXPLORE_PAGE }],
        direction: 'dependencies',
        maxDepth: 5,
        relation: 'semantic',
      },
      relevant: [
        {
          unitId: symbolUnit(EXPLORE_PAGE, 'ExplorePage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ExplorePage.tsx:43 component declaration',
        },
        {
          unitId: symbolUnit(PUBLIC_API, 'getFeed'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ExplorePage.tsx imports and calls getFeed from api/publicContent.ts:30',
        },
        {
          unitId: symbolUnit(PUBLIC_API, 'searchContent'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ExplorePage.tsx imports and calls searchContent from api/publicContent.ts:44',
        },
        {
          unitId: operationUnit('GET', '/api/feed'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'publicContent.ts:41 calls GET /api/feed defined in Z2.7 OpenAPI',
        },
        {
          unitId: operationUnit('GET', '/api/search'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'publicContent.ts:54 calls GET /api/search defined in Z2.7 OpenAPI',
        },
        {
          unitId: operationUnit('GET', '/api/categories'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'ExplorePage.tsx:120 calls GET /api/categories defined in Z2.7 OpenAPI',
        },
        {
          unitId: symbolUnit(AUTH_STORE, 'useAuth'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ExplorePage.tsx:54-55 reads auth status and userId via useAuth',
        },
        {
          unitId: symbolUnit(EXPLORE_PAGE, 'parseExploreKind'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ExplorePage.tsx:34 normalizes kind URL query parameter',
        },
        {
          unitId: behaviorUnit('explore-300ms-debounce'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis: 'ExplorePage.tsx:16,67-83 and ExplorePage.test.tsx verify 300ms search debounce',
        },
        {
          unitId: behaviorUnit('explore-two-char-search-rule'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis: 'ExplorePage.tsx:114-116 and ExplorePage.test.tsx verify >=2 char search gating',
        },
        {
          unitId: behaviorUnit('explore-kategorija-param-mapping'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis: 'ExplorePage.tsx:47 maps URL param kategorija to API category param',
        },
      ],
      candidates: [
        {
          unitId: symbolUnit(HOME_FEED, 'uniqueById'),
          kind: 'symbol',
          provenance: 'candidate',
          basis: 'ExplorePage.tsx:10 imports uniqueById from homeFeed.ts',
        },
        {
          unitId: symbolUnit(HOME_FEED, 'excludeIds'),
          kind: 'symbol',
          provenance: 'candidate',
          basis: 'ExplorePage.tsx:10 imports excludeIds from homeFeed.ts',
        },
      ],
      irrelevant: [
        {
          unitId: symbolUnit(UI_FILE, 'Button'),
          kind: 'symbol',
          basis: 'Generic button primitive unrelated to search/pagination logic',
        },
        {
          unitId: symbolUnit(BOOK_COVER, 'BookCover'),
          kind: 'symbol',
          basis: 'Presentational cover component reached via card rendering, not search/pagination',
        },
      ],
      incompleteLabelsNote:
        'Presentational card/UI children rendered by ExplorePage are unjudged unless explicitly listed.',
    },
    {
      id: 'saved-bookmark-removal',
      title: 'Saved bookmark removal',
      summary:
        'Trace SavedPage bookmark list queries, removal mutations, savedLibrary helpers, and unresolved callback diagnostics.',
      query: {
        description: 'SavedPage content and idea bookmark listing and removal flow',
        symbols: [{ name: 'SavedPage', file: SAVED_PAGE }],
        direction: 'dependencies',
        maxDepth: 4,
        relation: 'semantic',
      },
      relevant: [
        {
          unitId: symbolUnit(SAVED_PAGE, 'SavedPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'SavedPage.tsx:27 component declaration',
        },
        {
          unitId: operationUnit('GET', '/api/example/bookmarks'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'SavedPage.tsx:44 infinite query calls GET /api/example/bookmarks',
        },
        {
          unitId: operationUnit('GET', '/api/card-bookmarks'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'SavedPage.tsx:52 infinite query calls GET /api/card-bookmarks',
        },
        {
          unitId: operationUnit('DELETE', '/api/example/bookmarks/{contentId}'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis:
            'SavedPage.tsx:63 content removal mutation calls DELETE /api/example/bookmarks/{contentId}',
        },
        {
          unitId: operationUnit('DELETE', '/api/card-bookmarks/{cardId}'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'SavedPage.tsx:80 idea removal mutation calls DELETE /api/card-bookmarks/{cardId}',
        },
        {
          unitId: symbolUnit(SAVED_LIB, 'flattenUnique'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'SavedPage.tsx:90-91 deduplicates paged bookmark items via flattenUnique',
        },
        {
          unitId: symbolUnit(SAVED_LIB, 'takePagedItem'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'savedLibrary.ts:48 optimistic removal helper used by SavedPage runRemoval',
        },
        {
          unitId: symbolUnit(SAVED_LIB, 'restorePagedItem'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'savedLibrary.ts:84 rollback helper used by SavedPage runRemoval',
        },
        {
          unitId: diagnosticUnit(SAVED_LIB, 16, 'unresolved-callee'),
          kind: 'diagnostic',
          provenance: 'verified-graph',
          basis: 'savedLibrary.ts:16 callback idOf(item) is a real unresolved-local diagnostic',
        },
        {
          unitId: diagnosticUnit(SAVED_PAGE, 290, 'unresolved-callee'),
          kind: 'diagnostic',
          provenance: 'verified-graph',
          basis: 'SavedPage.tsx:290 callback request() inside runRemoval is unresolved-local',
        },
        {
          unitId: behaviorUnit('saved-inactive-tab-not-fetched'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis:
            'SavedPage.tsx:41,49 and SavedPage.test.tsx gate inactive library queries via enabled',
        },
      ],
      candidates: [
        {
          unitId: fileUnit('apps/web/src/features/bookmarks/SavedPage.test.tsx'),
          kind: 'file',
          provenance: 'candidate',
          basis: 'Unit test suite verifying SavedPage behavior (tests are not scanned)',
        },
      ],
      irrelevant: [
        {
          unitId: symbolUnit(UI_FILE, 'Button'),
          kind: 'symbol',
          basis: 'Generic button primitive unrelated to bookmark removal logic',
        },
        {
          unitId: symbolUnit(BOOK_COVER, 'BookCover'),
          kind: 'symbol',
          basis: 'Presentational cover component unrelated to bookmark removal',
        },
        {
          unitId: diagnosticUnit(BOOK_COVER, 28, 'unresolved-callee'),
          kind: 'diagnostic',
          basis:
            'React setFailed framework-boundary diagnostic in BookCover unrelated to bookmark removal',
        },
      ],
      incompleteLabelsNote:
        'Focuses on bookmark queries, deletes, savedLibrary helpers, and relevant unresolved-local diagnostics; UI layout subcomponents are unjudged.',
    },
    {
      id: 'concurrent-mutation-rollback',
      title: 'Concurrent mutation rollback',
      summary:
        'Trace removal guard and optimistic rollback functions from savedLibrary.ts to SavedPage callers.',
      query: {
        description: 'Per-item removal guard and rollback without clobbering concurrent removals',
        symbols: [
          { name: 'claimRemoval', file: SAVED_LIB },
          { name: 'restorePagedItem', file: SAVED_LIB },
        ],
        direction: 'dependents',
        maxDepth: 5,
        relation: 'semantic',
      },
      relevant: [
        {
          unitId: symbolUnit(SAVED_LIB, 'claimRemoval'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'savedLibrary.ts:33 prevents duplicate concurrent removals for the same token',
        },
        {
          unitId: symbolUnit(SAVED_LIB, 'restorePagedItem'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis:
            'savedLibrary.ts:84 restores one failed item without restoring other removed items',
        },
        {
          unitId: symbolUnit(SAVED_PAGE, 'runRemoval'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis:
            'SavedPage.tsx:273 orchestrates claimRemoval, takePagedItem, request, and restorePagedItem',
        },
        {
          unitId: symbolUnit(SAVED_PAGE, 'SavedPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'SavedPage.tsx:57,74 invokes runRemoval from remove and removeIdea mutations',
        },
        {
          unitId: diagnosticUnit(SAVED_LIB, 90, 'unresolved-callee'),
          kind: 'diagnostic',
          provenance: 'verified-graph',
          basis:
            'savedLibrary.ts:90 idOf(removed.item) unresolved-local callback inside restorePagedItem',
        },
        {
          unitId: behaviorUnit('concurrent-removal-preserves-other-deletes'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis:
            'savedLibrary.test.ts and SavedPage.test.tsx verify failed removal restores only itself',
        },
        {
          unitId: behaviorUnit('captured-userid-for-invalidation'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis:
            'SavedPage.tsx:58-68 captures input.userId at mutation start for cache key and invalidation',
        },
      ],
      candidates: [
        {
          unitId: fileUnit('apps/web/src/features/bookmarks/savedLibrary.test.ts'),
          kind: 'file',
          provenance: 'candidate',
          basis: 'Dedicated rollback unit test file (outside static graph)',
        },
      ],
      irrelevant: [
        {
          unitId: symbolUnit(BOOK_COVER, 'BookCover'),
          kind: 'symbol',
          basis: 'Unrelated presentational component',
        },
      ],
      incompleteLabelsNote:
        'App route wrapper and unrelated SavedPage presentation helpers are unjudged.',
    },
    {
      id: 'auth-cache-isolation',
      title: 'Authentication and cache isolation',
      summary:
        'Trace dependents of useAuth and POST /api/auth/login across pages, route guards, and auth-scoped caches.',
      query: {
        description: 'Auth store consumers, login path, and per-user cache isolation',
        symbols: [{ name: 'useAuth', file: AUTH_STORE }],
        operations: ['POST /api/auth/login'],
        direction: 'dependents',
        maxDepth: 5,
        relation: 'semantic',
      },
      relevant: [
        {
          unitId: symbolUnit(AUTH_STORE, 'useAuth'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'stores/auth.ts:17 Zustand auth hook',
        },
        {
          unitId: operationUnit('POST', '/api/auth/login'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'stores/auth.ts:34 calls POST /api/auth/login',
        },
        {
          unitId: symbolUnit(AUTH_PAGES, 'LoginPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'AuthPages.tsx:26 selects state.login from useAuth',
        },
        {
          unitId: symbolUnit(EXPLORE_PAGE, 'ExplorePage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ExplorePage.tsx:54-55 uses useAuth for userId and authReady',
        },
        {
          unitId: symbolUnit(SAVED_PAGE, 'SavedPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'SavedPage.tsx:29-30 uses useAuth to gate and key bookmark queries',
        },
        {
          unitId: symbolUnit(CONTENT_PAGE, 'ContentPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentPage.tsx:47-48 uses useAuth for user-scoped content cache',
        },
        {
          unitId: symbolUnit(GUARDS, 'RequireAuth'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'Guards.tsx:9 reads useAuth status to redirect unauthenticated users',
        },
        {
          unitId: behaviorUnit('auth-query-keys-include-userid'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis:
            'SavedPage.tsx:36-37, ContentPage.tsx:51, IdeaPage.tsx:30 include userId in TanStack query keys',
        },
        {
          unitId: behaviorUnit('auth-fetch-waits-until-ready'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis:
            'ContentPage.tsx:55, IdeaPage.tsx:34, SavedPage.tsx:41 gate queries on auth status',
        },
      ],
      candidates: [
        {
          unitId: symbolUnit(GUARDS, 'RequireAdmin'),
          kind: 'symbol',
          provenance: 'candidate',
          basis: 'Guards.tsx:40 admin route guard using useAuth',
        },
        {
          unitId: symbolUnit(BOOKMARK_BTN, 'BookmarkButton'),
          kind: 'symbol',
          provenance: 'candidate',
          basis: 'BookmarkButton.tsx:25-26 reads useAuth for redirect and cache key',
        },
      ],
      irrelevant: [
        {
          unitId: symbolUnit(BOOK_COVER, 'BookCover'),
          kind: 'symbol',
          basis: 'Does not consume auth state or auth endpoints',
        },
      ],
      incompleteLabelsNote:
        'Other admin pages that call useAuth are unjudged rather than labeled irrelevant.',
    },
    {
      id: 'reader-bookmark-sync',
      title: 'Reader and bookmark synchronization',
      summary:
        'Trace dependents of content/idea detail reads and card-bookmark removal across ContentPage, IdeaPage, and SavedPage.',
      query: {
        description: 'Reader pages and bookmark synchronization across content and idea views',
        operations: [
          'GET /api/content/{slug}',
          'GET /api/ideas/{cardId}',
          'DELETE /api/card-bookmarks/{cardId}',
        ],
        direction: 'dependents',
        maxDepth: 5,
        relation: 'semantic',
      },
      relevant: [
        {
          unitId: operationUnit('GET', '/api/content/{slug}'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'publicContent.ts:58 calls GET /api/content/{slug}',
        },
        {
          unitId: operationUnit('GET', '/api/ideas/{cardId}'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'publicContent.ts:62 calls GET /api/ideas/{cardId}',
        },
        {
          unitId: operationUnit('DELETE', '/api/card-bookmarks/{cardId}'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'Called by ContentPage, IdeaPage, and SavedPage',
        },
        {
          unitId: symbolUnit(PUBLIC_API, 'getContent'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'publicContent.ts:57 wrapper for GET /api/content/{slug}',
        },
        {
          unitId: symbolUnit(PUBLIC_API, 'getIdea'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'publicContent.ts:61 wrapper for GET /api/ideas/{cardId}',
        },
        {
          unitId: symbolUnit(CONTENT_PAGE, 'ContentPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentPage.tsx:44 reader page calling getContent and card-bookmark delete',
        },
        {
          unitId: symbolUnit(IDEA_PAGE, 'IdeaPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'IdeaPage.tsx:23 idea page calling getIdea and card-bookmark delete',
        },
        {
          unitId: symbolUnit(SAVED_PAGE, 'SavedPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'SavedPage.tsx:27 deletes card bookmarks via DELETE /api/card-bookmarks/{cardId}',
        },
        {
          unitId: behaviorUnit('tanstack-cache-invalidation-reader-bookmarks'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis:
            'ContentPage.tsx:93-98 and IdeaPage.tsx:58-62 invalidate content, idea, and bookmark query keys',
        },
      ],
      candidates: [
        {
          unitId: symbolUnit(BOOKMARK_BTN, 'BookmarkButton'),
          kind: 'symbol',
          provenance: 'candidate',
          basis: 'BookmarkButton.tsx invalidates feed, explore, bookmarks, and content on toggle',
        },
      ],
      irrelevant: [
        {
          unitId: symbolUnit(BOOK_COVER, 'BookCover'),
          kind: 'symbol',
          basis: 'Cover component is not a dependent of reader API operations',
        },
      ],
      incompleteLabelsNote: 'App route wiring and intermediate mutationFn closures are unjudged.',
    },
    {
      id: 'api-contract-changes',
      title: 'API contract changes',
      summary:
        'Trace frontend impact of changing DELETE /api/example/bookmarks/{contentId} across BookmarkButton, ContentPage, SavedPage, and App.',
      query: {
        description:
          'Frontend dependents affected by DELETE /api/example/bookmarks/{contentId} contract change',
        operations: ['DELETE /api/example/bookmarks/{contentId}'],
        direction: 'dependents',
        maxDepth: 5,
        relation: 'semantic',
      },
      relevant: [
        {
          unitId: operationUnit('DELETE', '/api/example/bookmarks/{contentId}'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'Z2.7 OpenAPI operation RemoveBookmark',
        },
        {
          unitId: symbolUnit(BOOKMARK_BTN, 'BookmarkButton'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'BookmarkButton.tsx:33 calls DELETE /api/example/bookmarks/{contentId}',
        },
        {
          unitId: symbolUnit(CONTENT_PAGE, 'removeContentBookmark'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentPage.tsx:26 helper calling DELETE /api/example/bookmarks/{contentId}',
        },
        {
          unitId: symbolUnit(CONTENT_PAGE, 'ContentPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentPage.tsx:90 calls removeContentBookmark',
        },
        {
          unitId: symbolUnit(SAVED_PAGE, 'SavedPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'SavedPage.tsx:63 calls DELETE /api/example/bookmarks/{contentId}',
        },
        {
          unitId: symbolUnit(APP_FILE, 'App'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'App.tsx routes ContentPage and SavedPage',
        },
        {
          unitId: behaviorUnit('backend-bookmark-endpoint-handler'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis:
            'ASP.NET BookmarkEndpoints.cs implements DELETE /api/example/bookmarks/{contentId} (backend not scanned)',
        },
      ],
      candidates: [
        {
          unitId: fileUnit('apps/web/src/types/api.generated.ts'),
          kind: 'file',
          provenance: 'candidate',
          basis: 'Generated OpenAPI TypeScript types file',
        },
      ],
      irrelevant: [
        {
          unitId: symbolUnit(BOOK_COVER, 'BookCover'),
          kind: 'symbol',
          basis: 'Unrelated presentational component outside bookmark deletion impact',
        },
        {
          unitId: diagnosticUnit(BOOK_COVER, 28, 'unresolved-callee'),
          kind: 'diagnostic',
          basis: 'BookCover framework diagnostic outside bookmark deletion impact scope',
        },
      ],
      incompleteLabelsNote:
        'Intermediate card components rendering BookmarkButton (ContentCard, FeaturedContent, etc.) are unjudged unless listed.',
    },
  ],
  recordedLiveEvidence: [
    {
      recordedAt: '2026-11-24T07:46:00Z',
      server: 'user-fullstack-sync-ai',
      taskId: 'saved-bookmark-removal',
      seedInput: 'SavedPage @ apps/web/src/features/bookmarks/SavedPage.tsx',
      direction: 'dependencies',
      relation: 'semantic',
      maxDepth: 4,
      characterBudget: 16_000,
      serializedCharacters: 14_776,
      returnedNodes: 10,
      budgetOmittedNodes: 49,
      budgetOmittedRelationships: 49,
      globalDiagnostics: 92,
      taskScopedDiagnostics: 21,
      returnedDiagnostics: 0,
      returnedOperations: 0,
      nodesBeyondDepth: 12,
      descriptionUsedForRetrieval: false,
      note: 'Recorded live Cursor MCP verification before F6.2. Kept separate from controlled benchmark runs. Demonstrates that structural proximity (distance-1 renders) survived while bookmark operations and task-scoped diagnostics were dropped.',
    },
  ],
});
