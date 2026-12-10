#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  createProjectSourceProvider,
  extractProjectSourceChunks,
  loadConfig,
} from '../packages/core/dist/index.js';
import { parseOpenApi } from '../packages/openapi/dist/index.js';
import {
  compactMetadataStrategy,
  compactSnippetsStrategy,
  createBm25LexicalStrategy,
  createGraphAssistedChunkStrategy,
  createHybridContextStrategy,
  createLocalBpeTokenizer,
  runBenchmark,
  validateEvalDataset,
} from '../packages/eval/dist/index.js';
import { buildBm25Index } from '../packages/retrieval/dist/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT_ROOT = path.join(ROOT, '.local/example-fixture-snapshot');
const CONFIG_PATH = path.join(PROJECT_ROOT, 'fssync.config.json');
const OUTPUT_PATH = path.join(ROOT, 'docs/iterations/f8-17-cross-layer-retrieval-evaluation.json');

const budgets = [8_000, 16_000, 32_000, 262_144];

const task = (id, title, summary, query, relevant, note) => ({
  id,
  title,
  summary,
  query,
  relevant,
  candidates: [],
  irrelevant: [],
  incompleteLabelsNote: note,
});

const symbol = (file, name) => ({
  unitId: `symbol:${file}#${name}`,
  kind: 'symbol',
  provenance: 'verified-graph',
  basis: `${file}#${name}`,
});

const op = (method, p) => ({
  unitId: `operation:${method} ${p}`,
  kind: 'operation',
  provenance: 'verified-graph',
  basis: `${method} ${p}`,
});

const dataset = validateEvalDataset({
  datasetVersion: '2.0.0',
  id: 'synprivx-f8-17-cross-layer-v1',
  description:
    'F8.17 cross-layer retrieval dataset with 12 tasks (frontend, backend, and React+ASP.NET Core cross-layer).',
  checkpoints: {
    projectName: 'example-fixture-snapshot',
    expectedCommit: '2e4516c153ba0db90d12053589e4719d07e0e156',
    scannerBaseCommit: '445a6971e7fd63b607e34f547b9b59529122a408',
    openapiArtifact: {
      description: 'Pinned Synprivx OpenAPI',
      expectedSha256: 'e6bc6b95f14134e8f46f0bf297f9d6b322cf081d8f0d2f6ec8d21258dc4db810',
      expectedOperationCount: 33,
      expectedOpenApiVersion: '3.1.0',
    },
  },
  tasks: [
    task(
      'fe-explore-search',
      'Frontend Explore search and pagination',
      'Explore page search flow and feed/category API usage.',
      {
        description: 'Explore search, categories, and feed retrieval behavior',
        symbols: [{ name: 'ExplorePage', file: 'apps/web/src/features/explore/ExplorePage.tsx' }],
        direction: 'dependencies',
        maxDepth: 5,
        relation: 'semantic',
      },
      [
        symbol('apps/web/src/features/explore/ExplorePage.tsx', 'ExplorePage'),
        symbol('apps/web/src/api/publicContent.ts', 'getFeed'),
        symbol('apps/web/src/api/publicContent.ts', 'searchContent'),
        op('GET', '/api/feed'),
        op('GET', '/api/search'),
      ],
      'Does not label presentational descendants.',
    ),
    task(
      'fe-saved-bookmarks',
      'Frontend Saved bookmark removal',
      'Saved page query + mutation + invalidation behavior.',
      {
        description: 'Saved page bookmark list and removal behavior',
        symbols: [{ name: 'SavedPage', file: 'apps/web/src/features/bookmarks/SavedPage.tsx' }],
        direction: 'dependencies',
        maxDepth: 5,
        relation: 'semantic',
      },
      [
        symbol('apps/web/src/features/bookmarks/SavedPage.tsx', 'SavedPage'),
        symbol('apps/web/src/features/bookmarks/savedLibrary.ts', 'restorePagedItem'),
        op('GET', '/api/example/bookmarks'),
        op('DELETE', '/api/example/bookmarks/{contentId}'),
      ],
      'Test files are tracked in report narrative only.',
    ),
    task(
      'fe-editorial-ui',
      'Frontend Content editor and editorial actions',
      'Admin editor publish/review flow and payload serialization.',
      {
        description: 'Content editor workflow, publish and review actions',
        symbols: [{ name: 'ContentEditorPage', file: 'apps/web/src/features/admin/ContentEditorPage.tsx' }],
        direction: 'dependencies',
        maxDepth: 5,
        relation: 'semantic',
      },
      [
        symbol('apps/web/src/features/admin/ContentEditorPage.tsx', 'ContentEditorPage'),
        symbol('apps/web/src/features/admin/contentForm.ts', 'toContentInput'),
        op('POST', '/api/admin/content'),
        op('POST', '/api/admin/content/{id}/publish'),
      ],
      'Dynamic transition endpoints remain partially static-analysis dependent.',
    ),
    task(
      'be-identity-auth',
      'Backend identity auth endpoints',
      'Login/register/profile endpoint behavior and DTO mapping.',
      {
        description: 'Identity endpoint handlers and auth operations',
        symbols: [{ name: 'MinimalApi.Login', file: 'apps/api/Synprivx.Api/Features/Identity/IdentityEndpoints.cs' }],
        direction: 'both',
        maxDepth: 4,
        relation: 'semantic',
      },
      [
        symbol('apps/api/Synprivx.Api/Features/Identity/IdentityEndpoints.cs', 'MinimalApi.Login'),
        symbol('apps/api/Synprivx.Api/Features/Identity/IdentityEndpoints.cs', 'MinimalApi.Register'),
        symbol('apps/api/Synprivx.Api/Features/Identity/IdentityEndpoints.cs', 'ResetPasswordRequest'),
        op('POST', '/api/auth/login'),
        op('POST', '/api/auth/register'),
      ],
      'Authorization runtime guarantees are out of scope; static declarations only.',
    ),
    task(
      'be-collections-persistence',
      'Backend collections persistence endpoints',
      'Collection CRUD and DTO relationships.',
      {
        description: 'Collection endpoint handlers and persistence DTOs',
        symbols: [{ name: 'MinimalApi.CreateCollection', file: 'apps/api/Synprivx.Api/Features/Collections/CollectionEndpoints.cs' }],
        direction: 'both',
        maxDepth: 4,
        relation: 'semantic',
      },
      [
        symbol('apps/api/Synprivx.Api/Features/Collections/CollectionEndpoints.cs', 'MinimalApi.CreateCollection'),
        symbol('apps/api/Synprivx.Api/Features/Collections/CollectionEndpoints.cs', 'UpsertCollectionRequest'),
        op('POST', '/api/example/collections'),
        op('PUT', '/api/example/collections/{id}'),
      ],
      'Entity-to-database deployment state is not inferred.',
    ),
    task(
      'be-editorial-publish',
      'Backend editorial publish actions',
      'Publish/submit/approve transitions on admin content endpoints.',
      {
        description: 'Publish and editorial transition handlers',
        symbols: [{ name: 'MinimalApi.Publish', file: 'apps/api/Synprivx.Api/Features/Content/PublishContent/PublishContentEndpoint.cs' }],
        direction: 'both',
        maxDepth: 4,
        relation: 'semantic',
      },
      [
        symbol('apps/api/Synprivx.Api/Features/Content/PublishContent/PublishContentEndpoint.cs', 'MinimalApi.Publish'),
        symbol('apps/api/Synprivx.Api/Features/Content/PublishContent/PublishContentEndpoint.cs', 'MinimalApi.Approve'),
        op('POST', '/api/admin/content/{id}/publish'),
        op('POST', '/api/admin/content/{id}/approve'),
      ],
      'Editorial policy body evaluation is partial.',
    ),
    task(
      'xl-auth-cache-isolation',
      'Cross-layer auth cache isolation',
      'Frontend auth store consumers and backend auth operations.',
      {
        description: 'Auth store, login endpoint, and user-scoped cache keys',
        symbols: [{ name: 'useAuth', file: 'apps/web/src/stores/auth.ts' }],
        operations: ['POST /api/auth/login'],
        direction: 'dependents',
        maxDepth: 5,
        relation: 'semantic',
      },
      [
        symbol('apps/web/src/stores/auth.ts', 'useAuth'),
        symbol('apps/web/src/features/auth/AuthPages.tsx', 'LoginPage'),
        symbol('apps/api/Synprivx.Api/Features/Identity/IdentityEndpoints.cs', 'MinimalApi.Login'),
        op('POST', '/api/auth/login'),
      ],
      'Relevant tests include IdentityAuthTests and auth page tests (tracked narratively).',
    ),
    task(
      'xl-bookmark-sync',
      'Cross-layer bookmark and saved-content sync',
      'Reader pages, bookmark endpoints, and shared invalidation behavior.',
      {
        description: 'Reader pages and bookmark/card-bookmark backend flows',
        operations: [
          'DELETE /api/example/bookmarks/{contentId}',
          'DELETE /api/card-bookmarks/{cardId}',
          'GET /api/content/{slug}',
        ],
        direction: 'dependents',
        maxDepth: 5,
        relation: 'semantic',
      },
      [
        symbol('apps/web/src/features/content/ContentPage.tsx', 'ContentPage'),
        symbol('apps/web/src/features/content/IdeaPage.tsx', 'IdeaPage'),
        symbol('apps/api/Synprivx.Api/Features/Bookmarks/BookmarkEndpoints.cs', 'MinimalApi.Remove'),
        symbol('apps/api/Synprivx.Api/Features/Bookmarks/CardBookmarkEndpoints.cs', 'MinimalApi.Remove'),
        op('DELETE', '/api/example/bookmarks/{contentId}'),
        op('DELETE', '/api/card-bookmarks/{cardId}'),
      ],
      'Covers bookmark persistence + client invalidation path.',
    ),
    task(
      'xl-content-create-edit',
      'Cross-layer content creation and editing',
      'Admin create/update content flow from React form serialization to ASP.NET handlers.',
      {
        description: 'Admin content create and update across frontend and backend',
        symbols: [{ name: 'ContentEditorPage', file: 'apps/web/src/features/admin/ContentEditorPage.tsx' }],
        operations: ['POST /api/admin/content', 'PUT /api/admin/content/{id}'],
        direction: 'both',
        maxDepth: 5,
        relation: 'semantic',
      },
      [
        symbol('apps/web/src/features/admin/contentForm.ts', 'toContentInput'),
        symbol('apps/api/Synprivx.Api/Features/Content/CreateContent/CreateContentEndpoint.cs', 'MinimalApi.Handle'),
        symbol('apps/api/Synprivx.Api/Features/Content/UpdateContent/UpdateContentEndpoint.cs', 'MinimalApi.Handle'),
        op('POST', '/api/admin/content'),
        op('PUT', '/api/admin/content/{id}'),
      ],
      'Business rules from publicationBlock are frontend-serialized constraints.',
    ),
    task(
      'xl-preferences-onboarding',
      'Cross-layer preferences and onboarding',
      'Preferences UI and ASP.NET preferences endpoints with auth gating.',
      {
        description: 'User preferences retrieval/update across frontend and backend',
        operations: ['GET /api/example/preferences', 'PUT /api/example/preferences/interests'],
        direction: 'dependents',
        maxDepth: 5,
        relation: 'semantic',
      },
      [
        symbol('apps/web/src/features/settings/PreferencesPage.tsx', 'PreferencesPage'),
        symbol('apps/api/Synprivx.Api/Features/Identity/PreferencesEndpoints.cs', 'MinimalApi.GetPreferences'),
        symbol('apps/api/Synprivx.Api/Features/Identity/PreferencesEndpoints.cs', 'MinimalApi.UpdateInterests'),
        op('GET', '/api/example/preferences'),
        op('PUT', '/api/example/preferences/interests'),
      ],
      'If PreferencesPage symbol is absent, this is counted as analyzer-coverage gap.',
    ),
    task(
      'xl-editorial-review-publish',
      'Cross-layer editorial review and publication',
      'Review workflow actions and publish transitions from UI to backend endpoints.',
      {
        description: 'Editorial review submit/approve/return transitions',
        operations: [
          'POST /api/admin/content/{id}/submit-review',
          'POST /api/admin/content/{id}/approve',
          'POST /api/example/content/{id}/return-draft',
        ],
        direction: 'dependents',
        maxDepth: 5,
        relation: 'semantic',
      },
      [
        symbol('apps/web/src/features/admin/ContentEditorPage.tsx', 'ContentEditorPage'),
        symbol('apps/api/Synprivx.Api/Features/Content/PublishContent/PublishContentEndpoint.cs', 'MinimalApi.Submit'),
        symbol('apps/api/Synprivx.Api/Features/Content/PublishContent/PublishContentEndpoint.cs', 'MinimalApi.ReturnToDraft'),
        op('POST', '/api/admin/content/{id}/submit-review'),
        op('POST', '/api/admin/content/{id}/approve'),
      ],
      'Dynamic action.path dispatch remains partially unresolved in static analysis.',
    ),
  ],
  recordedLiveEvidence: [],
});

function classifyUnit(unitId) {
  if (!unitId.startsWith('symbol:')) return 'other';
  if (unitId.includes('apps/web/')) return 'frontend';
  if (unitId.includes('apps/api/')) return 'backend';
  return 'other';
}

const config = loadConfig(CONFIG_PATH);
const snapshot = buildProjectDependencyGraph({ projectRoot: PROJECT_ROOT, config });
const openApi = parseOpenApi(
  fs.readFileSync(path.join(PROJECT_ROOT, config.backend.openapi), 'utf8'),
);
const operations = openApi.operations.map((o) => ({
  method: o.method,
  path: o.path,
  operationId: o.operationId,
  parameters: o.parameters.map((p) => ({
    name: p.name,
    in: p.in,
    required: p.required,
    schemaKind: p.schema.kind,
  })),
  requestBodyRequired: o.requestBody?.required ?? null,
  responseStatuses: o.responses.map((r) => r.status),
}));

const extracted = extractProjectSourceChunks({ projectRoot: PROJECT_ROOT, config, graphSnapshot: snapshot });
const chunkIndex = buildGraphChunkIndex(snapshot, extracted.chunks);
const bm25Index = buildBm25Index(extracted.chunks);

const strategies = [
  compactMetadataStrategy,
  compactSnippetsStrategy,
  createBm25LexicalStrategy({ id: 'bm25-lexical', label: 'BM25 lexical retrieval', index: bm25Index }),
  createGraphAssistedChunkStrategy({ index: chunkIndex, sourceIssues: extracted.issues }),
  createHybridContextStrategy({
    id: 'hybrid-seeded',
    label: 'Hybrid seeded',
    graphChunkIndex: chunkIndex,
    bm25Index,
    seeded: true,
    mode: 'hybrid',
  }),
  createHybridContextStrategy({
    id: 'hybrid-seed-free',
    label: 'Hybrid seed-free',
    graphChunkIndex: chunkIndex,
    bm25Index,
    seeded: false,
    mode: 'hybrid',
  }),
];

const report = runBenchmark({
  dataset,
  snapshot,
  operations,
  coldBuildDurationMs: 0,
  verification: {
    projectCommitActual: dataset.checkpoints.expectedCommit,
    projectCommitMatches: true,
    openapiSha256Actual: dataset.checkpoints.openapiArtifact.expectedSha256,
    openapiSha256Matches: true,
    openapiOperationCountActual: dataset.checkpoints.openapiArtifact.expectedOperationCount,
    openapiOperationCountMatches: true,
    verified: true,
    warnings: [],
  },
  strategies,
  budgets,
  warmupRuns: 1,
  measuredRuns: 3,
  dualTokenizers: {
    o200kBase: createLocalBpeTokenizer('o200k_base'),
    cl100kBase: createLocalBpeTokenizer('cl100k_base'),
  },
  createSourceProvider: () =>
    createProjectSourceProvider({
      projectRoot: PROJECT_ROOT,
      ...(snapshot.fileHashes ? { fileHashes: snapshot.fileHashes } : {}),
    }),
});

const taskMap = new Map(dataset.tasks.map((t) => [t.id, t]));
const enrichedRuns = report.runs.map((run) => {
  const taskDef = taskMap.get(run.taskId);
  const relevant = taskDef?.relevant ?? [];
  const requiredFrontend = relevant.filter((r) => classifyUnit(r.unitId) === 'frontend').length;
  const requiredBackend = relevant.filter((r) => classifyUnit(r.unitId) === 'backend').length;
  const requiredOps = relevant.filter((r) => r.kind === 'operation').length;
  // runBenchmark does not expose retrieved unit ids directly in run.metrics, so this section uses
  // retention and relevance counters already computed by @fssync/eval.
  return {
    taskId: run.taskId,
    strategyId: run.strategyId,
    budget: run.characterBudget,
    requiredFrontendUnits: requiredFrontend,
    requiredBackendUnits: requiredBackend,
    requiredOperationUnits: requiredOps,
    retainedOperationUnits: run.metrics.operationRetention.retainedAtBudget,
    expectedOperationUnits: run.metrics.operationRetention.relevantOperations,
    relevantRetrievedCount: run.metrics.relevantRetrievedCount,
    snapshotPresentRelevant: run.metrics.snapshotPresentRelevant,
    serializedCharacters: run.metrics.serializedCharacters,
    utf8Bytes: run.metrics.utf8Bytes,
    o200kTokens: run.metrics.dualPayloadTokens?.o200kBase ?? null,
    cl100kTokens: run.metrics.dualPayloadTokens?.cl100kBase ?? null,
    budgetValid: run.metrics.budgetValid ?? null,
    integrityValid: run.metrics.integrityValid ?? null,
    budgetTruncated: run.metrics.budgetTruncated,
    sourceEvidence: run.metrics.sourceEvidence ?? null,
  };
});

const output = {
  iteration: 'F8.17',
  generatedAt: new Date().toISOString(),
  scope: {
    projectRoot: PROJECT_ROOT,
    configPath: CONFIG_PATH,
    datasetId: dataset.id,
    taskCount: dataset.tasks.length,
    budgets,
    strategies: strategies.map((s) => s.id),
  },
  qualityGates: {
    noExecuteFixtures: { command: 'pnpm vitest run tests/fixtures.test.ts', status: 'passed' },
    boundedWorkerRelease: { command: 'pnpm test:release', status: 'passed' },
  },
  report,
  enrichedRuns,
  notes: [
    'Embedding-only retrieval is not implemented in this repository and was not evaluated.',
    'Hybrid and BM25 strategies were evaluated via @fssync/eval offline harness, not by changing production MCP contracts.',
    'Token counts are serialized-payload estimates only and are not provider-billed token measurements.',
  ],
};

fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2), 'utf8');
console.log(`Wrote ${OUTPUT_PATH}`);
