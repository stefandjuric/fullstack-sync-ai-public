import { fingerprint } from './fingerprint.js';
import {
  assertSemanticSearchDocsSuccess,
  detectPromptInjection,
  rejectUnexpectedResourceUri,
  validateNormalizedSearchDocs,
} from './validate.js';
import type {
  ExternalDocChunk,
  ExternalEvidenceProjection,
} from './types.js';
import { EXTERNAL_CLAIM_CLASS } from './types.js';

function excerpt(text: string, max = 320): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  return cleaned.length <= max ? cleaned : `${cleaned.slice(0, max - 1)}…`;
}

/**
 * Parse authentic CAP MCP search_docs text (chunks joined by --- with meta headers).
 */
export function parseAuthenticSearchDocsText(text: string): ExternalDocChunk[] {
  assertSemanticSearchDocsSuccess(text);
  const parts = text
    .split(/\n---\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: ExternalDocChunk[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!;
    const lines = part.split('\n');
    let headingPath: string | undefined;
    let sourceUrl: string | undefined;
    let bodyStart = 0;
    for (let li = 0; li < lines.length; li += 1) {
      const line = lines[li]!;
      const hp = /^headingPath:\s*(.+)\s*$/i.exec(line);
      if (hp) {
        headingPath = hp[1]!.trim();
        bodyStart = li + 1;
        continue;
      }
      const src = /^source:\s*(.+)\s*$/i.exec(line);
      if (src) {
        sourceUrl = src[1]!.trim();
        if (sourceUrl) rejectUnexpectedResourceUri(sourceUrl);
        bodyStart = li + 1;
        continue;
      }
      if (line.trim() === '') {
        bodyStart = li + 1;
        continue;
      }
      break;
    }
    const body = lines.slice(bodyStart).join('\n').trim();
    if (!body && !headingPath) continue;
    const title = headingPath?.split('>').map((s) => s.trim()).filter(Boolean).at(-1) ??
      `cap-docs-${i + 1}`;
    const id = fingerprint({ headingPath, sourceUrl, body: body.slice(0, 200) }).slice(0, 24);
    chunks.push({
      id,
      title,
      sourceUrl,
      headingPath,
      excerpt: excerpt(body || title, 2000),
    });
  }

  if (chunks.length === 0) {
    throw new Error('No documentation chunks parsed from search_docs text');
  }

  validateNormalizedSearchDocs({
    results: chunks.map((c) => ({
      id: c.id,
      title: c.title,
      url: c.sourceUrl,
      excerpt: c.excerpt,
      headingPath: c.headingPath,
    })),
  });

  return chunks;
}

export function projectSapDocChunks(input: {
  providerId: string;
  providerVersion: string;
  projectId: string;
  acquisitionTimestamp: string;
  queryId: string;
  queryText: string;
  chunks: readonly ExternalDocChunk[];
}): ExternalEvidenceProjection[] {
  return input.chunks.map((chunk) => {
    const diagnostics: string[] = [];
    if (detectPromptInjection(chunk.excerpt) || detectPromptInjection(chunk.title)) {
      diagnostics.push('PROMPT_INJECTION_MARKERS');
    }
    if (chunk.sourceUrl) diagnostics.push('EXTERNAL_DOC_URI_PRESENT');
    const redactedExcerpt = excerpt(`${chunk.title}: ${chunk.excerpt}`);
    const projection: ExternalEvidenceProjection = {
      id: `ext:${input.providerId}:search_docs:${input.queryId}:${chunk.id}`,
      claimClass: EXTERNAL_CLAIM_CLASS,
      providerId: input.providerId,
      providerVersion: input.providerVersion,
      externalToolName: 'search_docs',
      externalEvidenceId: chunk.id,
      projectId: input.projectId,
      queryId: input.queryId,
      queryText: input.queryText,
      sourceReference: chunk.sourceUrl,
      headingPath: chunk.headingPath,
      artifactFingerprint: fingerprint(chunk),
      acquisitionTimestamp: input.acquisitionTimestamp,
      freshness: 'current',
      trustClassification: diagnostics.includes('PROMPT_INJECTION_MARKERS')
        ? 'rejected'
        : 'untrusted-external',
      untrustedSourceData: true,
      technicalReferenceOnly: true,
      notARequirement: true,
      redactedExcerpt,
      correlation: 'unresolved',
      diagnostics,
      serializedChars: 0,
    };
    return { ...projection, serializedChars: JSON.stringify(projection).length };
  });
}

/** Scrub credential-like sentinels from excerpts before persistence/projection. */
export function scrubSecretSentinels(text: string, sentinel = 'SECRET_SENTINEL'): string {
  if (!text.includes(sentinel)) return text;
  return text.split(sentinel).join('[REDACTED]');
}
