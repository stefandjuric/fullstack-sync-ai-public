import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { DIAGNOSTIC_CLASSIFICATIONS, EDGE_TYPES, IMPACT_RELATIONS } from '@fssync/core';
import { TASK_DIRECTIONS } from '@fssync/context';
import { parseOpenApi } from '@fssync/openapi';
import { z } from 'zod';
import {
  EVAL_DATASET_V2_VERSION,
  EVAL_DATASET_VERSION,
  LABEL_PROVENANCE_KINDS,
  RELEVANCE_UNIT_KINDS,
  type BehavioralEvidenceRequirement,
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

const sourceEvidenceSpanSchema = z.object({
  file: z.string().min(1),
  startLine: z.number().int().min(1),
  endLine: z.number().int().min(1),
  requiredCodeFragments: z.array(z.string().min(1)).min(1),
  analyzableOwnerUnitId: z.string().min(1).nullable(),
});

const behavioralEvidenceRequirementSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  behaviorUnitId: z.string().min(1).optional(),
  scope: z.enum(['analyzable', 'outside-frontend-scope']),
  basis: z.string().min(1),
  spans: z.array(sourceEvidenceSpanSchema),
});

const evalTaskSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().min(1),
  query: taskQuerySchema,
  relevant: z.array(labeledUnitSchema),
  candidates: z.array(labeledUnitSchema),
  irrelevant: z.array(irrelevantUnitSchema),
  evidenceRequirements: z.array(behavioralEvidenceRequirementSchema).optional(),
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
  datasetVersion: z.union([z.literal(EVAL_DATASET_VERSION), z.literal(EVAL_DATASET_V2_VERSION)]),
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
  const seenEvidence = new Set<string>();
  for (const req of task.evidenceRequirements ?? []) {
    if (seenEvidence.has(req.id)) {
      throw new EvalDatasetError(
        `Task "${task.id}" has duplicate behavioral evidence requirement "${req.id}".`,
      );
    }
    seenEvidence.add(req.id);
    if (req.scope === 'analyzable' && req.spans.length === 0) {
      throw new EvalDatasetError(
        `Task "${task.id}" analyzable evidence "${req.id}" must specify at least one source span.`,
      );
    }
    for (const span of req.spans) {
      if (span.endLine < span.startLine) {
        throw new EvalDatasetError(
          `Task "${task.id}" evidence "${req.id}" has invalid line span ${span.startLine}-${span.endLine}.`,
        );
      }
    }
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

const CONTENT_EDITOR_PAGE = 'apps/web/src/features/admin/ContentEditorPage.tsx';
const CONTENT_FORM = 'apps/web/src/features/admin/contentForm.ts';
const EDITORIAL_ACTIONS = 'apps/web/src/features/admin/editorialActions.ts';

const EVIDENCE_BY_TASK_ID: Readonly<Record<string, readonly BehavioralEvidenceRequirement[]>> = {
  'explore-search-pagination': [
    {
      id: 'ev-explore-debounce',
      title: '300ms search debounce timer',
      behaviorUnitId: behaviorUnit('explore-300ms-debounce'),
      scope: 'analyzable',
      basis: 'ExplorePage.tsx:67-83 sets window.setTimeout(..., exploreSearchDebounceMs) to commit draft query.',
      spans: [
        {
          file: EXPLORE_PAGE,
          startLine: 67,
          endLine: 83,
          requiredCodeFragments: ['window.setTimeout', 'exploreSearchDebounceMs'],
          analyzableOwnerUnitId: symbolUnit(EXPLORE_PAGE, 'ExplorePage'),
        },
      ],
    },
    {
      id: 'ev-explore-two-char-rule',
      title: 'Minimum 2-character search gating',
      behaviorUnitId: behaviorUnit('explore-two-char-search-rule'),
      scope: 'analyzable',
      basis: 'ExplorePage.tsx:113-116 distinguishes shortQuery (len===1), searching (len>=2), and browsing (len===0).',
      spans: [
        {
          file: EXPLORE_PAGE,
          startLine: 113,
          endLine: 116,
          requiredCodeFragments: ['committed.length === 1', 'committed.length >= 2'],
          analyzableOwnerUnitId: symbolUnit(EXPLORE_PAGE, 'ExplorePage'),
        },
      ],
    },
    {
      id: 'ev-explore-kategorija-param',
      title: 'URL kategorija param mapping and kind parser',
      behaviorUnitId: behaviorUnit('explore-kategorija-param-mapping'),
      scope: 'analyzable',
      basis: 'ExplorePage.tsx:46-48 reads params.get("kategorija") and parseExploreKind(params.get("kind")).',
      spans: [
        {
          file: EXPLORE_PAGE,
          startLine: 46,
          endLine: 48,
          requiredCodeFragments: ['params.get("kategorija")', 'parseExploreKind'],
          analyzableOwnerUnitId: symbolUnit(EXPLORE_PAGE, 'ExplorePage'),
        },
      ],
    },
    {
      id: 'ev-explore-public-api-wrappers',
      title: 'getFeed and searchContent query-string serialization',
      scope: 'analyzable',
      basis: 'publicContent.ts:30-55 builds URLSearchParams and calls /api/feed and /api/search.',
      spans: [
        {
          file: PUBLIC_API,
          startLine: 30,
          endLine: 42,
          requiredCodeFragments: ['function getFeed', '/api/feed'],
          analyzableOwnerUnitId: symbolUnit(PUBLIC_API, 'getFeed'),
        },
        {
          file: PUBLIC_API,
          startLine: 44,
          endLine: 55,
          requiredCodeFragments: ['function searchContent', '/api/search'],
          analyzableOwnerUnitId: symbolUnit(PUBLIC_API, 'searchContent'),
        },
      ],
    },
  ],
  'saved-bookmark-removal': [
    {
      id: 'ev-saved-inactive-tab-gating',
      title: 'Inactive SavedPage library tab query gating',
      behaviorUnitId: behaviorUnit('saved-inactive-tab-not-fetched'),
      scope: 'analyzable',
      basis: 'SavedPage.tsx:39-54 gates content and idea infinite queries via enabled: signedIn && view === ...',
      spans: [
        {
          file: SAVED_PAGE,
          startLine: 39,
          endLine: 54,
          requiredCodeFragments: ['enabled: signedIn && view === "content"', 'enabled: signedIn && view === "ideas"'],
          analyzableOwnerUnitId: symbolUnit(SAVED_PAGE, 'SavedPage'),
        },
      ],
    },
    {
      id: 'ev-saved-run-removal-orchestration',
      title: 'runRemoval optimistic removal, rollback, and guard cleanup',
      scope: 'analyzable',
      basis: 'SavedPage.tsx:273-302 coordinates claimRemoval, takePagedItem, request, restorePagedItem, releaseRemoval.',
      spans: [
        {
          file: SAVED_PAGE,
          startLine: 273,
          endLine: 302,
          requiredCodeFragments: ['claimRemoval(', 'takePagedItem(', 'restorePagedItem(', 'releaseRemoval('],
          analyzableOwnerUnitId: symbolUnit(SAVED_PAGE, 'runRemoval'),
        },
      ],
    },
    {
      id: 'ev-saved-take-restore-helpers',
      title: 'takePagedItem and restorePagedItem paged cache mutations',
      scope: 'analyzable',
      basis: 'savedLibrary.ts:48-103 removes loaded rows and restores failed items without clobbering concurrent deletes.',
      spans: [
        {
          file: SAVED_LIB,
          startLine: 48,
          endLine: 73,
          requiredCodeFragments: ['function takePagedItem', 'totalCount - 1'],
          analyzableOwnerUnitId: symbolUnit(SAVED_LIB, 'takePagedItem'),
        },
        {
          file: SAVED_LIB,
          startLine: 84,
          endLine: 103,
          requiredCodeFragments: ['function restorePagedItem', 'items.splice('],
          analyzableOwnerUnitId: symbolUnit(SAVED_LIB, 'restorePagedItem'),
        },
      ],
    },
  ],
  'concurrent-mutation-rollback': [
    {
      id: 'ev-rollback-claim-guard',
      title: 'Per-token concurrent removal guard',
      scope: 'analyzable',
      basis: 'savedLibrary.ts:33-41 rejects duplicate in-flight removals for the same token.',
      spans: [
        {
          file: SAVED_LIB,
          startLine: 33,
          endLine: 37,
          requiredCodeFragments: ['pendingRemovals.has(token)', 'pendingRemovals.add(token)'],
          analyzableOwnerUnitId: symbolUnit(SAVED_LIB, 'claimRemoval'),
        },
      ],
    },
    {
      id: 'ev-rollback-restore-isolated',
      title: 'Isolated rollback preserving concurrent deletes',
      behaviorUnitId: behaviorUnit('concurrent-removal-preserves-other-deletes'),
      scope: 'analyzable',
      basis: 'savedLibrary.ts:84-103 splices only the failed item back into the latest cache state.',
      spans: [
        {
          file: SAVED_LIB,
          startLine: 84,
          endLine: 103,
          requiredCodeFragments: ['function restorePagedItem', 'items.splice(', 'totalCount + 1'],
          analyzableOwnerUnitId: symbolUnit(SAVED_LIB, 'restorePagedItem'),
        },
      ],
    },
    {
      id: 'ev-rollback-captured-userid',
      title: 'Mutation captures input.userId for cache key and invalidation',
      behaviorUnitId: behaviorUnit('captured-userid-for-invalidation'),
      scope: 'analyzable',
      basis: 'SavedPage.tsx:56-72 uses input.userId for token, key, and invalidation queries.',
      spans: [
        {
          file: SAVED_PAGE,
          startLine: 56,
          endLine: 72,
          requiredCodeFragments: ['["bookmarks", input.userId]', '/api/example/bookmarks/${input.id}'],
          analyzableOwnerUnitId: symbolUnit(SAVED_PAGE, 'SavedPage'),
        },
      ],
    },
  ],
  'auth-cache-isolation': [
    {
      id: 'ev-auth-store-transitions',
      title: 'Zustand auth store login and status transitions',
      scope: 'analyzable',
      basis: 'stores/auth.ts:17-51 manages loading/anonymous/authenticated transitions and /api/auth/login.',
      spans: [
        {
          file: AUTH_STORE,
          startLine: 17,
          endLine: 51,
          requiredCodeFragments: ['/api/auth/login', 'status: "authenticated"'],
          analyzableOwnerUnitId: symbolUnit(AUTH_STORE, 'useAuth'),
        },
      ],
    },
    {
      id: 'ev-auth-require-guard',
      title: 'RequireAuth waits for auth ready and redirects unauthenticated users',
      scope: 'analyzable',
      basis: 'Guards.tsx:9-18 checks status === "loading" and redirects to /prijava?povratak=.',
      spans: [
        {
          file: GUARDS,
          startLine: 9,
          endLine: 18,
          requiredCodeFragments: ['status === "loading"', 'status !== "authenticated"', '/prijava?povratak='],
          analyzableOwnerUnitId: symbolUnit(GUARDS, 'RequireAuth'),
        },
      ],
    },
    {
      id: 'ev-auth-userid-cache-keys',
      title: 'User-scoped TanStack query keys and auth-ready query gating',
      behaviorUnitId: behaviorUnit('auth-query-keys-include-userid'),
      scope: 'analyzable',
      basis: 'SavedPage.tsx:36-42 and ContentPage.tsx:50-56 scope query keys by userId and wait for auth status.',
      spans: [
        {
          file: SAVED_PAGE,
          startLine: 36,
          endLine: 42,
          requiredCodeFragments: ['["bookmarks", userId]', 'enabled: signedIn'],
          analyzableOwnerUnitId: symbolUnit(SAVED_PAGE, 'SavedPage'),
        },
        {
          file: CONTENT_PAGE,
          startLine: 50,
          endLine: 56,
          requiredCodeFragments: ['["content", slug, userId]', 'status !== "loading"'],
          analyzableOwnerUnitId: symbolUnit(CONTENT_PAGE, 'ContentPage'),
        },
      ],
    },
  ],
  'reader-bookmark-sync': [
    {
      id: 'ev-reader-detail-api',
      title: 'getContent and getIdea detail fetch wrappers',
      scope: 'analyzable',
      basis: 'publicContent.ts:57-63 calls /api/content/${slug} and /api/ideas/${cardId}.',
      spans: [
        {
          file: PUBLIC_API,
          startLine: 57,
          endLine: 63,
          requiredCodeFragments: ['/api/content/${slug}', '/api/ideas/${cardId}'],
          analyzableOwnerUnitId: symbolUnit(PUBLIC_API, 'getContent'),
        },
      ],
    },
    {
      id: 'ev-reader-content-sync',
      title: 'ContentPage optimistic card-bookmark mutation and cache invalidation',
      behaviorUnitId: behaviorUnit('tanstack-cache-invalidation-reader-bookmarks'),
      scope: 'analyzable',
      basis: 'ContentPage.tsx:103-131 updates bookmarkedCardIds optimistically and invalidates content, card-bookmarks, and idea.',
      spans: [
        {
          file: CONTENT_PAGE,
          startLine: 103,
          endLine: 131,
          requiredCodeFragments: ['saveCardBookmark(', '["card-bookmarks", userId]', '["idea", input.cardId]'],
          analyzableOwnerUnitId: symbolUnit(CONTENT_PAGE, 'ContentPage'),
        },
      ],
    },
    {
      id: 'ev-reader-idea-sync',
      title: 'IdeaPage optimistic card-bookmark mutation and cache invalidation',
      behaviorUnitId: behaviorUnit('tanstack-cache-invalidation-reader-bookmarks'),
      scope: 'analyzable',
      basis: 'IdeaPage.tsx:39-63 updates isBookmarked optimistically and invalidates ideaKey, card-bookmarks, and content.',
      spans: [
        {
          file: IDEA_PAGE,
          startLine: 39,
          endLine: 63,
          requiredCodeFragments: ['isBookmarked: next', '["card-bookmarks", userId]', '["content"]'],
          analyzableOwnerUnitId: symbolUnit(IDEA_PAGE, 'IdeaPage'),
        },
      ],
    },
  ],
  'api-contract-changes': [
    {
      id: 'ev-contract-bookmark-button',
      title: 'BookmarkButton DELETE /api/example/bookmarks/{contentId} callsite and invalidation',
      scope: 'analyzable',
      basis: 'BookmarkButton.tsx:30-40 invokes DELETE /api/example/bookmarks/${contentId} and invalidates feed/explore/bookmarks/content.',
      spans: [
        {
          file: BOOKMARK_BTN,
          startLine: 30,
          endLine: 40,
          requiredCodeFragments: ['/api/example/bookmarks/${contentId}', 'method: "DELETE"'],
          analyzableOwnerUnitId: symbolUnit(BOOKMARK_BTN, 'BookmarkButton'),
        },
      ],
    },
    {
      id: 'ev-contract-content-helper',
      title: 'ContentPage removeContentBookmark API wrapper',
      scope: 'analyzable',
      basis: 'ContentPage.tsx:26-28 wraps DELETE /api/example/bookmarks/${contentId}.',
      spans: [
        {
          file: CONTENT_PAGE,
          startLine: 26,
          endLine: 28,
          requiredCodeFragments: ['removeContentBookmark', 'method: "DELETE"'],
          analyzableOwnerUnitId: symbolUnit(CONTENT_PAGE, 'removeContentBookmark'),
        },
      ],
    },
    {
      id: 'ev-contract-saved-delete',
      title: 'SavedPage DELETE /api/example/bookmarks/{contentId} mutation callsite',
      scope: 'analyzable',
      basis: 'SavedPage.tsx:56-71 calls DELETE /api/example/bookmarks/${input.id} inside runRemoval.',
      spans: [
        {
          file: SAVED_PAGE,
          startLine: 56,
          endLine: 71,
          requiredCodeFragments: ['/api/example/bookmarks/${input.id}', 'method: "DELETE"'],
          analyzableOwnerUnitId: symbolUnit(SAVED_PAGE, 'SavedPage'),
        },
      ],
    },
    {
      id: 'ev-contract-backend-handler',
      title: 'ASP.NET BookmarkEndpoints DELETE handler (backend outside frontend analyzer scope)',
      behaviorUnitId: behaviorUnit('backend-bookmark-endpoint-handler'),
      scope: 'outside-frontend-scope',
      basis: 'ASP.NET BookmarkEndpoints.cs implements DELETE /api/example/bookmarks/{contentId}; backend C# is not scanned by @fssync/react-analyzer.',
      spans: [],
    },
  ],
};

/**
 * Separately versioned Synprivx evaluation dataset (v2.0.0) for F6.3d.5d compact context offline evaluation.
 * Preserves all 6 frozen F6.2 tasks verbatim, adds frozen-source behavioral evidence requirements across
 * all tasks, and adds `content-editor-editorial-flow` (ContentEditorPage) defined from frozen source before
 * running any compact comparisons.
 */
export const SYNPRIVX_COMPACT_EVAL_DATASET: EvalDataset = validateEvalDataset({
  datasetVersion: EVAL_DATASET_V2_VERSION,
  id: 'synprivx-f6-3d-v2',
  description:
    'Seven Synprivx tasks frozen at checkpoint 08c3d41 with Z2.7 OpenAPI contract (37 operations): the six F6.2 tasks plus separately versioned ContentEditorPage, with independent frozen-source behavioral evidence requirements.',
  checkpoints: SYNPRIVX_EVAL_DATASET.checkpoints,
  tasks: [
    ...SYNPRIVX_EVAL_DATASET.tasks.map((task) => ({
      ...task,
      evidenceRequirements: EVIDENCE_BY_TASK_ID[task.id] ?? [],
    })),
    {
      id: 'content-editor-editorial-flow',
      title: 'Content editor editorial flow and persistence',
      summary:
        'Trace ContentEditorPage queries, persistence, publication guards, role-based editorial actions, form payload serialization, and stale-response protection.',
      query: {
        description:
          'ContentEditorPage editorial workflow, form serialization, publication guards, and admin API mutations',
        symbols: [{ name: 'ContentEditorPage', file: CONTENT_EDITOR_PAGE }],
        direction: 'dependencies',
        maxDepth: 4,
        relation: 'semantic',
      },
      relevant: [
        {
          unitId: symbolUnit(CONTENT_EDITOR_PAGE, 'ContentEditorPage'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:81 admin content editor component declaration',
        },
        {
          unitId: symbolUnit(CONTENT_EDITOR_PAGE, 'persist'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:222 builds content payload and dispatches POST/PUT',
        },
        {
          unitId: symbolUnit(CONTENT_EDITOR_PAGE, 'beginPersist'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:196 captures pendingTarget and submittedGeneration',
        },
        {
          unitId: symbolUnit(CONTENT_EDITOR_PAGE, 'acceptSaved'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:201 guards server response application against route changes',
        },
        {
          unitId: symbolUnit(CONTENT_EDITOR_PAGE, 'applyServer'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:167 resets form state without advancing formGeneration',
        },
        {
          unitId: symbolUnit(CONTENT_EDITOR_PAGE, 'savedValues'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:129 hydrates form values, sorted cards, and sourceLinks',
        },
        {
          unitId: symbolUnit(CONTENT_EDITOR_PAGE, 'mapSourceLinks'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:59 partitions content-level vs card-level source links',
        },
        {
          unitId: symbolUnit(CONTENT_EDITOR_PAGE, 'changeKind'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:212 confirms before discarding populated book metadata',
        },
        {
          unitId: symbolUnit(CONTENT_EDITOR_PAGE, 'bookFieldsBlank'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:208 checks whether book metadata fields are empty',
        },
        {
          unitId: symbolUnit(CONTENT_FORM, 'toContentInput'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'contentForm.ts:67 serializes ContentInput including cards, sourceLinks, replaceCards, bookDetails',
        },
        {
          unitId: symbolUnit(CONTENT_FORM, 'toSourceLinkInput'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'contentForm.ts:47 maps catalog sourceId vs raw url and cardId vs cardIndex',
        },
        {
          unitId: symbolUnit(CONTENT_FORM, 'publicationBlock'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'contentForm.ts:41 enforces IDEA single-card and BOOK_SUMMARY required metadata rules',
        },
        {
          unitId: symbolUnit(EDITORIAL_ACTIONS, 'editorialActions'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'editorialActions.ts:14 computes role/status editorial permission flags',
        },
        {
          unitId: symbolUnit(AUTH_STORE, 'useAuth'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:86 selects authenticated user from useAuth',
        },
        {
          unitId: symbolUnit(AUTH_STORE, 'isAdmin'),
          kind: 'symbol',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:87 determines admin privileges via isAdmin(user)',
        },
        {
          unitId: operationUnit('GET', '/api/categories'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:89 loads categories for editor select input',
        },
        {
          unitId: operationUnit('GET', '/api/admin/sources'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:92 loads catalog sources for reference picker',
        },
        {
          unitId: operationUnit('GET', '/api/admin/content/{id}'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:97 loads existing content in edit mode',
        },
        {
          unitId: operationUnit('POST', '/api/admin/content'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:238 creates new content in create mode',
        },
        {
          unitId: operationUnit('PUT', '/api/admin/content/{id}'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:240 updates existing content in edit mode',
        },
        {
          unitId: operationUnit('POST', '/api/admin/content/{id}/publish'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:275 publishes existing content after persist',
        },
        {
          unitId: operationUnit('POST', '/api/admin/content/{id}/submit-review'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:298 submits draft for editorial review',
        },
        {
          unitId: operationUnit('DELETE', '/api/admin/content/{id}'),
          kind: 'operation',
          provenance: 'verified-graph',
          basis: 'ContentEditorPage.tsx:324 deletes content after confirmation',
        },
        {
          unitId: behaviorUnit('content-editor-dynamic-editorial-transitions'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis:
            'ContentEditorPage.tsx:312-315,505-533 dispatches approve, return-draft, and unpublish via dynamic /api/admin/content/${id}/${action.path} template',
        },
        {
          unitId: behaviorUnit('content-editor-form-generation-guard'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis:
            'ContentEditorPage.tsx:167-206 and ContentEditorPage.test.tsx prevent stale server responses from overwriting newer local edits',
        },
        {
          unitId: behaviorUnit('content-editor-book-removal-and-replace-cards'),
          kind: 'behavior',
          provenance: 'verified-behavior',
          basis:
            'ContentEditorPage.tsx:222-241 and contentForm.ts:67-113 control clearBookDetails, sendIncompleteBook, and replaceCards payload semantics',
        },
      ],
      candidates: [
        {
          unitId: fileUnit('apps/web/src/features/admin/ContentEditorPage.test.tsx'),
          kind: 'file',
          provenance: 'candidate',
          basis: 'Unit test suite verifying ContentEditorPage editorial workflows (tests not scanned)',
        },
        {
          unitId: fileUnit('apps/web/src/features/admin/contentForm.test.ts'),
          kind: 'file',
          provenance: 'candidate',
          basis: 'Unit tests for contentForm payload and publicationBlock rules',
        },
        {
          unitId: fileUnit('apps/web/src/features/admin/editorialActions.test.ts'),
          kind: 'file',
          provenance: 'candidate',
          basis: 'Unit tests for editorialActions role/status state machine',
        },
      ],
      irrelevant: [
        {
          unitId: symbolUnit(UI_FILE, 'Button'),
          kind: 'symbol',
          basis: 'Generic button UI primitive unrelated to editorial workflow logic',
        },
        {
          unitId: symbolUnit(UI_FILE, 'Input'),
          kind: 'symbol',
          basis: 'Generic input UI primitive unrelated to editorial workflow logic',
        },
        {
          unitId: symbolUnit(UI_FILE, 'TextArea'),
          kind: 'symbol',
          basis: 'Generic textarea UI primitive unrelated to editorial workflow logic',
        },
        {
          unitId: symbolUnit(UI_FILE, 'Field'),
          kind: 'symbol',
          basis: 'Generic form-field wrapper unrelated to editorial workflow logic',
        },
      ],
      evidenceRequirements: [
        {
          id: 'ev-editor-persist-mutation',
          title: 'persist() book-clearing confirmation, replaceCards flag, and POST/PUT dispatch',
          behaviorUnitId: behaviorUnit('content-editor-book-removal-and-replace-cards'),
          scope: 'analyzable',
          basis: 'ContentEditorPage.tsx:222-241 computes clearBookDetails, sendIncompleteBook, replaceCards, and selects POST vs PUT.',
          spans: [
            {
              file: CONTENT_EDITOR_PAGE,
              startLine: 222,
              endLine: 241,
              requiredCodeFragments: ['clearBookDetails', 'replaceCards', 'toContentInput(', '/api/admin/content'],
              analyzableOwnerUnitId: symbolUnit(CONTENT_EDITOR_PAGE, 'persist'),
            },
          ],
        },
        {
          id: 'ev-editor-form-payload',
          title: 'toContentInput() and toSourceLinkInput() request serialization rules',
          behaviorUnitId: behaviorUnit('content-editor-book-removal-and-replace-cards'),
          scope: 'analyzable',
          basis: 'contentForm.ts:47-113 maps card/sourceLink fields, replaceCards, and bookDetails null/object rules.',
          spans: [
            {
              file: CONTENT_FORM,
              startLine: 67,
              endLine: 113,
              requiredCodeFragments: ['function toContentInput', 'input.replaceCards = true', 'input.bookDetails = null'],
              analyzableOwnerUnitId: symbolUnit(CONTENT_FORM, 'toContentInput'),
            },
          ],
        },
        {
          id: 'ev-editor-publication-block',
          title: 'publicationBlock() IDEA single-card and BOOK_SUMMARY metadata enforcement',
          scope: 'analyzable',
          basis: 'contentForm.ts:41-45 rejects IDEA with cards.length !== 1 and BOOK_SUMMARY without title/author.',
          spans: [
            {
              file: CONTENT_FORM,
              startLine: 41,
              endLine: 45,
              requiredCodeFragments: ['values.kind === "IDEA"', 'values.cards.length !== 1', 'bookPublicationMessage'],
              analyzableOwnerUnitId: symbolUnit(CONTENT_FORM, 'publicationBlock'),
            },
          ],
        },
        {
          id: 'ev-editor-role-actions',
          title: 'editorialActions() role and status permissions matrix',
          scope: 'analyzable',
          basis: 'editorialActions.ts:14-35 computes canEdit, saveDraft, submitReview, approve, returnToDraft, unpublish, publishNow, remove.',
          spans: [
            {
              file: EDITORIAL_ACTIONS,
              startLine: 14,
              endLine: 35,
              requiredCodeFragments: ['function editorialActions', 'approve:', 'returnToDraft:', 'publishNow:'],
              analyzableOwnerUnitId: symbolUnit(EDITORIAL_ACTIONS, 'editorialActions'),
            },
          ],
        },
        {
          id: 'ev-editor-dynamic-transitions',
          title: 'Dynamic editorial transition endpoint (/api/admin/content/${id}/${action.path})',
          behaviorUnitId: behaviorUnit('content-editor-dynamic-editorial-transitions'),
          scope: 'analyzable',
          basis: 'ContentEditorPage.tsx:312-321 calls /api/admin/content/${id}/${action.path} for approve, return-draft, and unpublish.',
          spans: [
            {
              file: CONTENT_EDITOR_PAGE,
              startLine: 312,
              endLine: 321,
              requiredCodeFragments: ['/api/admin/content/${id}/${action.path}', 'invalidateQueries'],
              analyzableOwnerUnitId: symbolUnit(CONTENT_EDITOR_PAGE, 'ContentEditorPage'),
            },
          ],
        },
        {
          id: 'ev-editor-form-generation-guard',
          title: 'Stale server response and form-generation guard',
          behaviorUnitId: behaviorUnit('content-editor-form-generation-guard'),
          scope: 'analyzable',
          basis: 'ContentEditorPage.tsx:167-206 tracks applyingServer, formGeneration, submittedGeneration, and pendingTarget.',
          spans: [
            {
              file: CONTENT_EDITOR_PAGE,
              startLine: 167,
              endLine: 174,
              requiredCodeFragments: ['applyingServer.current = true', 'formGeneration.current = submittedGeneration.current'],
              analyzableOwnerUnitId: symbolUnit(CONTENT_EDITOR_PAGE, 'applyServer'),
            },
            {
              file: CONTENT_EDITOR_PAGE,
              startLine: 196,
              endLine: 206,
              requiredCodeFragments: ['pendingTarget.current =', 'acceptSaved('],
              analyzableOwnerUnitId: symbolUnit(CONTENT_EDITOR_PAGE, 'acceptSaved'),
            },
          ],
        },
      ],
      incompleteLabelsNote:
        'UI primitives, CardSources/SourceLinkFields sub-forms, toast/format utilities, and dynamic transition targets outside static path analysis are unjudged unless explicitly listed.',
    },
  ],
  recordedLiveEvidence: SYNPRIVX_EVAL_DATASET.recordedLiveEvidence,
});
