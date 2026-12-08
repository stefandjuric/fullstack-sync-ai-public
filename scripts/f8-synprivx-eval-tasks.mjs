/** Shared frozen F8.17/F8.19 Synprivx tasks + synthetic unseen tasks for packing evals. */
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

/** Frozen F8.17 tasks (11). Do not add a 12th filler task. */
const frozenTasks = [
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
      symbols: [
        {
          name: 'MinimalApi.CreateCollection',
          file: 'apps/api/Synprivx.Api/Features/Collections/CollectionEndpoints.cs',
        },
      ],
      direction: 'both',
      maxDepth: 4,
      relation: 'semantic',
    },
    [
      symbol(
        'apps/api/Synprivx.Api/Features/Collections/CollectionEndpoints.cs',
        'MinimalApi.CreateCollection',
      ),
      symbol(
        'apps/api/Synprivx.Api/Features/Collections/CollectionEndpoints.cs',
        'UpsertCollectionRequest',
      ),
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
      symbols: [
        {
          name: 'MinimalApi.Publish',
          file: 'apps/api/Synprivx.Api/Features/Content/PublishContent/PublishContentEndpoint.cs',
        },
      ],
      direction: 'both',
      maxDepth: 4,
      relation: 'semantic',
    },
    [
      symbol(
        'apps/api/Synprivx.Api/Features/Content/PublishContent/PublishContentEndpoint.cs',
        'MinimalApi.Publish',
      ),
      symbol(
        'apps/api/Synprivx.Api/Features/Content/PublishContent/PublishContentEndpoint.cs',
        'MinimalApi.Approve',
      ),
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
      symbol(
        'apps/api/Synprivx.Api/Features/Content/CreateContent/CreateContentEndpoint.cs',
        'MinimalApi.Handle',
      ),
      symbol(
        'apps/api/Synprivx.Api/Features/Content/UpdateContent/UpdateContentEndpoint.cs',
        'MinimalApi.Handle',
      ),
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
      symbol(
        'apps/api/Synprivx.Api/Features/Identity/PreferencesEndpoints.cs',
        'MinimalApi.GetPreferences',
      ),
      symbol(
        'apps/api/Synprivx.Api/Features/Identity/PreferencesEndpoints.cs',
        'MinimalApi.UpdateInterests',
      ),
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
      symbol(
        'apps/api/Synprivx.Api/Features/Content/PublishContent/PublishContentEndpoint.cs',
        'MinimalApi.Submit',
      ),
      symbol(
        'apps/api/Synprivx.Api/Features/Content/PublishContent/PublishContentEndpoint.cs',
        'MinimalApi.ReturnToDraft',
      ),
      op('POST', '/api/admin/content/{id}/submit-review'),
      op('POST', '/api/admin/content/{id}/approve'),
    ],
    'Dynamic action.path dispatch remains partially unresolved in static analysis.',
  ),
];

/** Unseen synthetic tasks to reduce overfitting risk (not part of frozen Synprivx labels). */
const syntheticTasks = [
  task(
    'syn-category-admin',
    'Synthetic category admin cross-layer',
    'Unseen category admin flow mixing FE naming and backend endpoint vocabulary.',
    {
      description:
        'CategoryEndpoints MinimalApi.Create and admin categories UI with POST /api/example/categories',
      // Dataset validation requires ≥1 seed field; hybrid-seed-free ignores these.
      operations: ['POST /api/example/categories'],
      direction: 'both',
      maxDepth: 4,
      relation: 'semantic',
    },
    [
      symbol('apps/api/Synprivx.Api/Features/Categories/CategoryEndpoints.cs', 'MinimalApi.Create'),
      op('POST', '/api/example/categories'),
    ],
    'Synthetic F8.18 unseen task; labels are independently verified against snapshot.',
  ),
  task(
    'syn-feed-get',
    'Synthetic public feed retrieval',
    'Unseen feed retrieval naming without explicit seeds.',
    {
      description: 'getFeed HomePage GET /api/feed public content feed retrieval',
      operations: ['GET /api/feed'],
      direction: 'dependencies',
      maxDepth: 4,
      relation: 'semantic',
    },
    [
      symbol('apps/web/src/api/publicContent.ts', 'getFeed'),
      op('GET', '/api/feed'),
    ],
    'Synthetic F8.18 unseen task.',
  ),
];


export { task, symbol, op, frozenTasks, syntheticTasks };
