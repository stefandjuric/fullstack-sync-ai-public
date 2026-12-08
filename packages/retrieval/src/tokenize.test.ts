import { describe, expect, it } from 'vitest';
import {
  decomposeRawToken,
  splitIdentifierSegment,
  tokenizeQuery,
  tokenizeText,
} from './tokenize.js';

describe('Code-aware tokenizer (@fssync/retrieval)', () => {
  it('splits camelCase, PascalCase, acronyms, and digits accurately', () => {
    expect(splitIdentifierSegment('getUserById')).toEqual(['get', 'user', 'by', 'id']);
    expect(splitIdentifierSegment('ContentEditorPage')).toEqual(['content', 'editor', 'page']);
    expect(splitIdentifierSegment('HTTPServer')).toEqual(['http', 'server']);
    expect(splitIdentifierSegment('XMLHttpRequest')).toEqual(['xml', 'http', 'request']);
    expect(splitIdentifierSegment('getAPIKey')).toEqual(['get', 'api', 'key']);
    expect(splitIdentifierSegment('parseJSON2Html')).toEqual(['parse', 'json', '2', 'html']);
    expect(splitIdentifierSegment('300ms')).toEqual(['300', 'ms']);
    expect(splitIdentifierSegment('v2')).toEqual(['v', '2']);
  });

  it('handles snake_case, SCREAMING_SNAKE_CASE, and kebab-case alongside original identifiers', () => {
    expect(decomposeRawToken('form_generation_id')).toEqual({
      original: 'form_generation_id',
      parts: ['form', 'generation', 'id'],
    });
    expect(decomposeRawToken('BOOK_SUMMARY')).toEqual({
      original: 'book_summary',
      parts: ['book', 'summary'],
    });
    expect(decomposeRawToken('card-bookmarks')).toEqual({
      original: 'card-bookmarks',
      parts: ['card', 'bookmarks'],
    });
    expect(decomposeRawToken('simple')).toEqual({
      original: 'simple',
      parts: ['simple'],
    });
  });

  it('prevents artificial TF and document-length inflation from identifier expansion', () => {
    const res = tokenizeText('ContentEditorPage');
    expect(res.rawTokenCount).toBe(1);
    expect(res.termFrequencies.get('contenteditorpage')).toBe(1);
    expect(res.termFrequencies.get('content')).toBeCloseTo(1 / 3, 10);
    expect(res.termFrequencies.get('editor')).toBeCloseTo(1 / 3, 10);
    expect(res.termFrequencies.get('page')).toBeCloseTo(1 / 3, 10);

    // Split part weights sum strictly to 1.0, never 3.0.
    const splitSum =
      (res.termFrequencies.get('content') ?? 0) +
      (res.termFrequencies.get('editor') ?? 0) +
      (res.termFrequencies.get('page') ?? 0);
    expect(splitSum).toBeCloseTo(1.0, 10);

    // Query weighting caps sub-parts at 1/parts.length unless standalone word is also present.
    const q1 = new Map(tokenizeQuery('ContentEditorPage').map((t) => [t.term, t.weight]));
    expect(q1.get('contenteditorpage')).toBe(1);
    expect(q1.get('editor')).toBeCloseTo(1 / 3, 10);

    const q2 = new Map(tokenizeQuery('ContentEditorPage editor').map((t) => [t.term, t.weight]));
    expect(q2.get('editor')).toBe(1);
  });

  it('tokenizes file paths, API paths, and template-literal API paths consistently', () => {
    const fileTok = tokenizeText('apps/web/src/features/admin/ContentEditorPage.tsx');
    expect(fileTok.termFrequencies.has('admin')).toBe(true);
    expect(fileTok.termFrequencies.has('contenteditorpage')).toBe(true);
    expect(fileTok.termFrequencies.has('editor')).toBe(true);
    expect(fileTok.termFrequencies.has('tsx')).toBe(true);

    const openApiQuery = new Map(
      tokenizeQuery('DELETE /api/example/bookmarks/{contentId}').map((t) => [t.term, t.weight]),
    );
    const codeLiteral = tokenizeText('await apiDelete(`/api/example/bookmarks/${contentId}`)');

    expect(openApiQuery.has('/api/example/bookmarks/{contentid}')).toBe(true);
    expect(codeLiteral.termFrequencies.has('/api/example/bookmarks/{contentid}')).toBe(true);
    expect(openApiQuery.has('bookmarks')).toBe(true);
    expect(codeLiteral.termFrequencies.has('bookmarks')).toBe(true);
    expect(codeLiteral.termFrequencies.has('contentid')).toBe(true);
  });

  it('normalizes case and Unicode (NFC) and handles empty or punctuation-only inputs', () => {
    // Composed vs decomposed 'é' normalize identically.
    const composed = tokenizeText('CaféRésumé');
    const decomposed = tokenizeText('Cafe\u0301Re\u0301sume\u0301');
    expect([...composed.termFrequencies.entries()].sort()).toEqual(
      [...decomposed.termFrequencies.entries()].sort(),
    );
    expect(composed.termFrequencies.has('café')).toBe(true);
    expect(composed.termFrequencies.has('résumé')).toBe(true);

    expect(tokenizeText('')).toEqual({ rawTokenCount: 0, termFrequencies: new Map() });
    expect(tokenizeText('   --- () [] {} ;;; ')).toEqual({
      rawTokenCount: 0,
      termFrequencies: new Map(),
    });
    expect(tokenizeQuery('')).toEqual([]);
    expect(tokenizeQuery('   !!!   ')).toEqual([]);
  });
});
