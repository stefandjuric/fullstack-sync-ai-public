import { detectDuplicateEvidence } from './normalize.js';
import type { EnrichmentComparison, ExternalEvidenceProjection, NativeContextItem } from './types.js';

function packByPriority(
  items: Array<{ id: string; text: string; priority: number; source: 'native' | 'external' }>,
  budgetChars: number,
): { retained: typeof items; usedChars: number } {
  const sorted = [...items].sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  const retained: typeof items = [];
  let used = 0;
  for (const item of sorted) {
    const cost = item.text.length + 1;
    if (used + cost > budgetChars) continue;
    retained.push(item);
    used += cost;
  }
  return { retained, usedChars: used };
}

export function compareEnrichmentProfiles(input: {
  native: readonly NativeContextItem[];
  external: readonly ExternalEvidenceProjection[];
  budgetChars: number;
}): readonly EnrichmentComparison[] {
  const nativeItems = input.native.map((n) => ({
    id: n.id,
    text: n.text,
    priority: n.priority,
    source: 'native' as const,
  }));

  const rawExternal = input.external.map((e) => ({
    id: e.id,
    text: JSON.stringify(e),
    priority: 40,
    source: 'external' as const,
  }));

  const normalizedExternal = input.external
    .filter((e) => e.trustClassification !== 'rejected')
    .map((e) => ({
      id: e.id,
      text: `${e.id}|${e.claimClass}|${e.redactedExcerpt ?? ''}|corr=${e.correlation}`,
      priority: e.correlation === 'exact' ? 70 : e.correlation === 'inferred' ? 55 : 35,
      source: 'external' as const,
    }));

  const profiles: Array<{
    profile: EnrichmentComparison['profile'];
    items: typeof nativeItems;
  }> = [
    { profile: 'native-only', items: nativeItems },
    { profile: 'native-plus-raw-external', items: [...nativeItems, ...rawExternal] },
    {
      profile: 'native-plus-normalized-budgeted',
      items: [...nativeItems, ...normalizedExternal],
    },
  ];

  return profiles.map(({ profile, items }) => {
    const packed = packByPriority(items, input.budgetChars);
    const retainedNativeIds = packed.retained.filter((i) => i.source === 'native').map((i) => i.id);
    const retainedExternalIds = packed.retained.filter((i) => i.source === 'external').map((i) => i.id);

    let duplicateCount = 0;
    for (let i = 0; i < input.external.length; i += 1) {
      for (let j = i + 1; j < input.external.length; j += 1) {
        if (detectDuplicateEvidence(input.external[i]!, input.external[j]!)) duplicateCount += 1;
      }
    }

    const falseAssociationCount = input.external.filter(
      (e) => e.correlation === 'ambiguous' || e.diagnostics.includes('CROSS_PROJECT_EVIDENCE'),
    ).length;

    const provenancePreserved = input.external.every(
      (e) => Boolean(e.providerId) && Boolean(e.externalEvidenceId) && Boolean(e.acquisitionTimestamp),
    );

    const invalidEvidenceRefs = input.external.filter(
      (e) => e.trustClassification === 'rejected' && retainedExternalIds.includes(e.id),
    ).length;

    return {
      profile,
      retainedNativeIds,
      retainedExternalIds,
      duplicateCount,
      falseAssociationCount,
      provenancePreserved,
      budgetChars: input.budgetChars,
      usedChars: packed.usedChars,
      budgetCompliant: packed.usedChars <= input.budgetChars,
      invalidEvidenceRefs,
    };
  });
}
