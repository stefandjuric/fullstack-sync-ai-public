/**
 * Frozen paraphrased queries for F8.21 semantic retrieval experiment.
 * Expected evidence was frozen BEFORE any semantic evaluation.
 * Queries intentionally omit exact source identifiers where possible.
 */
import { symbol, op } from './f8-synprivx-eval-tasks.mjs';

const paraphrasedTasks = [
  {
    id: 'para-fe-saved-restore',
    sourceTaskId: 'fe-saved-bookmarks',
    group: 'frontend',
    query:
      'How does the client put a removed library card back into the paginated saved list after an undo?',
    expectedEvidence: [
      symbol('apps/web/src/features/bookmarks/savedLibrary.ts', 'restorePagedItem'),
      symbol('apps/web/src/features/bookmarks/SavedPage.tsx', 'SavedPage'),
    ],
    notes: 'Targets restorePagedItem without naming the symbol; known F8.20 retrievalMissed.',
  },
  {
    id: 'para-fe-editorial-serialize',
    sourceTaskId: 'fe-editorial-ui',
    group: 'frontend',
    query:
      'Where is the admin editor form converted into the API payload shape before create or publish?',
    expectedEvidence: [
      symbol('apps/web/src/features/admin/contentForm.ts', 'toContentInput'),
      symbol('apps/web/src/features/admin/ContentEditorPage.tsx', 'ContentEditorPage'),
    ],
    notes: 'Targets toContentInput; persistent retrievalMissed under F8.20 adaptive-combined.',
  },
  {
    id: 'para-be-reset-password-dto',
    sourceTaskId: 'be-identity-auth',
    group: 'backend',
    query: 'Which request body type carries the password reset fields for the identity API?',
    expectedEvidence: [
      symbol(
        'apps/api/Synprivx.Api/Features/Identity/IdentityEndpoints.cs',
        'ResetPasswordRequest',
      ),
    ],
    notes: 'DTO name avoided; known retrievalMissed.',
  },
  {
    id: 'para-be-collections-create',
    sourceTaskId: 'be-collections-persistence',
    group: 'backend',
    query: 'How are new user collections created and updated through the me collections API?',
    expectedEvidence: [
      symbol(
        'apps/api/Synprivx.Api/Features/Collections/CollectionEndpoints.cs',
        'MinimalApi.CreateCollection',
      ),
      op('POST', '/api/example/collections'),
      op('PUT', '/api/example/collections/{id}'),
    ],
    notes: 'Collection create/update; known retrievalMissed ops + handler.',
  },
  {
    id: 'para-xl-idea-bookmark-remove',
    sourceTaskId: 'xl-bookmark-sync',
    group: 'cross-layer',
    query:
      'What happens on the reader idea page and backend when a user removes a saved content bookmark?',
    expectedEvidence: [
      symbol('apps/web/src/features/content/IdeaPage.tsx', 'IdeaPage'),
      symbol('apps/api/Synprivx.Api/Features/Bookmarks/BookmarkEndpoints.cs', 'MinimalApi.Remove'),
      op('DELETE', '/api/example/bookmarks/{contentId}'),
    ],
    notes: 'Paraphrase without IdeaPage / MinimalApi.Remove identifiers.',
  },
];

export { paraphrasedTasks };
