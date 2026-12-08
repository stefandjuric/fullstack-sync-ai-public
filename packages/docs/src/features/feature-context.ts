import type {
  DocumentationSnapshot,
  FeatureContextProjection,
  ObservationRelevanceKind,
} from '../types.js';
import { isBusinessOrientedRelevance, isTechnicalRelevance } from './relevance.js';

/**
 * Deterministic feature context projection for future F9.7 MCP integration.
 * No new retrieval algorithm — filters and projects existing snapshot data.
 */
export function projectFeatureContext(
  snapshot: DocumentationSnapshot,
  featureId: string,
  view: 'summary' | 'detailed',
): FeatureContextProjection {
  const feature = snapshot.features.find((f) => f.id === featureId);
  if (!feature) {
    throw new Error(`Unknown feature id: ${featureId}`);
  }

  const rules = snapshot.businessRules.filter((r) => feature.businessRuleIds.includes(r.id));
  const business = rules.filter((r) => r.relevance && isBusinessOrientedRelevance(r.relevance));
  const technical = rules.filter((r) => r.relevance && isTechnicalRelevance(r.relevance));
  // Rules without relevance treated as technical for summary omission
  const unmarked = rules.filter((r) => !r.relevance);

  const byRelevance: Record<string, number> = {};
  for (const rule of rules) {
    const key: ObservationRelevanceKind = rule.relevance ?? 'unresolved-observation';
    byRelevance[key] = (byRelevance[key] ?? 0) + 1;
  }

  const summaryBusiness = business;
  const detailedTechnical = [...technical, ...unmarked];

  const selectedBusiness = view === 'summary' ? summaryBusiness : business;
  const selectedTechnical = view === 'summary' ? [] : detailedTechnical;

  const omittedBusiness = view === 'summary' ? 0 : 0;
  const omittedTechnical =
    view === 'summary' ? technical.length + unmarked.length : 0;

  const evidenceIds = unique([
    ...feature.evidenceIds,
    ...rules.flatMap((r) => r.evidenceIds),
  ]);

  const graphNodeIds = unique([
    ...(feature.frontendSymbolRefs ?? []),
    ...(feature.backendSymbolRefs ?? []),
    ...(feature.dtoRefs ?? []),
    ...(feature.persistenceRefs ?? []),
    ...(feature.discoveryAnchorIds ?? []),
  ]);

  return {
    featureId,
    view,
    feature,
    graphNodeIds,
    apiOperations: [...(feature.apiOperations ?? [])],
    businessOrientedRuleIds: selectedBusiness.map((r) => r.id).sort((a, b) => a.localeCompare(b)),
    technicalObservationIds: selectedTechnical.map((r) => r.id).sort((a, b) => a.localeCompare(b)),
    requirementIds: [...feature.requirementIds],
    testIds: [...feature.testIds],
    evidenceIds,
    unresolvedRelationshipNotes: [...(feature.unresolvedRelationshipNotes ?? [])],
    omitted: {
      businessRuleCount: omittedBusiness,
      technicalObservationCount: omittedTechnical,
      byRelevance:
        view === 'summary'
          ? Object.fromEntries(
              Object.entries(byRelevance).filter(([k]) =>
                isTechnicalRelevance(k as ObservationRelevanceKind) ||
                k === 'input-validation' ||
                k === 'declarative-constraint' ||
                k === 'unresolved-observation',
              ),
            )
          : {},
    },
    provenanceNotes: [
      'Projection filters existing documentation snapshot fields only.',
      'No new retrieval ranking is applied.',
      feature.candidateStatus === 'discovered-candidate'
        ? 'Feature is a discovered candidate, not a human-approved definition.'
        : 'Feature marked human-defined.',
      view === 'summary'
        ? `Summary omits ${omittedTechnical} technical/low-relevance observations (counts exposed in omitted).`
        : 'Detailed view includes technical observations.',
    ],
  };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}
