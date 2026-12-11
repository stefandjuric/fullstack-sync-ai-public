import type { SapCapDocsImportSnapshot } from './types.js';

export interface SapCapDocsProjectionItem {
  readonly id: string;
  readonly title: string;
  readonly sourceUrl?: string;
  readonly headingPath?: string;
  readonly excerpt: string;
  readonly queryId?: string;
  readonly claimClass: 'imported-tool-claim';
  readonly untrustedSourceData: true;
  readonly technicalReferenceOnly: true;
  readonly notARequirement: true;
}

export interface SapCapDocsProjection {
  readonly providerId: string;
  readonly freshness: string;
  readonly cacheKey: string;
  readonly items: readonly SapCapDocsProjectionItem[];
  readonly notes: readonly string[];
}

export function projectSapCapDocs(
  snapshot: SapCapDocsImportSnapshot,
  options?: { readonly maxItems?: number },
): SapCapDocsProjection {
  const maxItems = options?.maxItems ?? 48;
  const items: SapCapDocsProjectionItem[] = [];
  for (const projection of snapshot.projections) {
    if (projection.trustClassification === 'rejected') continue;
    items.push({
      id: projection.id,
      title: projection.headingPath?.split('>').at(-1)?.trim() ?? projection.externalEvidenceId,
      sourceUrl: projection.sourceReference,
      headingPath: projection.headingPath,
      excerpt: projection.redactedExcerpt ?? '',
      queryId: projection.queryId,
      claimClass: 'imported-tool-claim',
      untrustedSourceData: true,
      technicalReferenceOnly: true,
      notARequirement: true,
    });
    if (items.length >= maxItems) break;
  }
  return {
    providerId: snapshot.providerId,
    freshness: snapshot.freshness,
    cacheKey: snapshot.cacheKey,
    items,
    notes: [
      'SAP CAP documentation is technical reference guidance, not project requirements.',
      'Imported via external MCP SNAPSHOT acquisition; claimClass=imported-tool-claim.',
      ...snapshot.diagnostics.slice(0, 8),
    ],
  };
}

export function formatSapCapDocsProjectionReport(projection: SapCapDocsProjection): string {
  const lines = [
    `SAP CAP docs projection (${projection.items.length} items, freshness=${projection.freshness})`,
    ...projection.notes.slice(0, 4).map((n) => `- ${n}`),
  ];
  for (const item of projection.items.slice(0, 12)) {
    lines.push(`* ${item.title}${item.sourceUrl ? ` <${item.sourceUrl}>` : ''}`);
  }
  return lines.join('\n');
}
