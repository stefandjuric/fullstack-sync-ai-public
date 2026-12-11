import type {
  IntelligenceContextSection,
  IntelligenceSelectionCap,
  IntelligenceSelectionLimits,
  PassiveIntelligenceContribution,
} from './types.js';
import {
  DEFAULT_INTELLIGENCE_BUDGET_CAP,
  DEFAULT_INTELLIGENCE_BUDGET_FLOOR,
  DEFAULT_INTELLIGENCE_BUDGET_SHARE,
  DEFAULT_INTELLIGENCE_SELECTION_LIMITS,
  INTELLIGENCE_CONTEXT_SECTION_VERSION,
} from './types.js';
import { selectTaskRelevantIntelligence, type IntelligenceSelectionSeeds } from './select.js';

export function reserveIntelligenceBudget(characterBudget: number): {
  readonly baseBudget: number;
  readonly intelligenceBudget: number;
} {
  const raw = Math.floor(characterBudget * DEFAULT_INTELLIGENCE_BUDGET_SHARE);
  const intelligenceBudget = Math.max(
    DEFAULT_INTELLIGENCE_BUDGET_FLOOR,
    Math.min(DEFAULT_INTELLIGENCE_BUDGET_CAP, raw),
  );
  if (intelligenceBudget >= characterBudget) {
    const half = Math.max(400, Math.floor(characterBudget / 2));
    return {
      baseBudget: characterBudget - half,
      intelligenceBudget: half,
    };
  }
  return {
    baseBudget: characterBudget - intelligenceBudget,
    intelligenceBudget,
  };
}

function buildSection(
  selected: PassiveIntelligenceContribution,
  limits: IntelligenceSelectionCap,
  omitted: IntelligenceContextSection['omittedByBudget'],
): IntelligenceContextSection {
  return {
    sectionVersion: INTELLIGENCE_CONTEXT_SECTION_VERSION,
    enabled: true,
    projectId: selected.projectId,
    generationConsistencyRef: selected.generationConsistencyRef,
    providers: selected.providers,
    csn: selected.csn,
    odata: selected.odata,
    odataOperations: selected.odataOperations,
    sarif: selected.sarif,
    sapDocs: selected.sapDocs,
    correlations: selected.correlations,
    diagnostics: selected.diagnostics,
    notes: selected.notes,
    omittedByBudget: omitted,
    limits,
    untrustedSourceData: true,
    analysisCompleted: false,
    importedClaimsAreNotVerifiedFacts: true,
  };
}

/**
 * Pack a contribution into a budgeted intelligence section.
 * Shrinks lowest-priority lists until JSON fits characterBudget.
 */
export function packIntelligenceSection(
  contribution: PassiveIntelligenceContribution,
  seeds: IntelligenceSelectionSeeds,
  characterBudget: number,
  limits?: IntelligenceSelectionLimits,
): IntelligenceContextSection {
  const capped = {
    maxCsn: limits?.maxCsn ?? DEFAULT_INTELLIGENCE_SELECTION_LIMITS.maxCsn,
    maxOData: limits?.maxOData ?? DEFAULT_INTELLIGENCE_SELECTION_LIMITS.maxOData,
    maxODataOperations:
      limits?.maxODataOperations ?? DEFAULT_INTELLIGENCE_SELECTION_LIMITS.maxODataOperations,
    maxSarif: limits?.maxSarif ?? DEFAULT_INTELLIGENCE_SELECTION_LIMITS.maxSarif,
    maxSapDocs: limits?.maxSapDocs ?? DEFAULT_INTELLIGENCE_SELECTION_LIMITS.maxSapDocs,
    maxCorrelations:
      limits?.maxCorrelations ?? DEFAULT_INTELLIGENCE_SELECTION_LIMITS.maxCorrelations,
    maxCorrelationDepth:
      limits?.maxCorrelationDepth ?? DEFAULT_INTELLIGENCE_SELECTION_LIMITS.maxCorrelationDepth,
  };

  let selected = selectTaskRelevantIntelligence(contribution, seeds, capped);
  const initialCounts = {
    csn: selected.csn.length,
    odata: selected.odata.length,
    odataOperations: selected.odataOperations.length,
    sarif: selected.sarif.length,
    sapDocs: selected.sapDocs.length,
    correlations: selected.correlations.length,
  };

  const omitted = {
    csn: 0,
    odata: 0,
    odataOperations: 0,
    sarif: 0,
    sapDocs: 0,
    correlations: 0,
  };

  let section = buildSection(selected, capped, omitted);
  let text = JSON.stringify(section);
  const budget = limits?.characterBudget ?? characterBudget;

  const shrinkOrder: (keyof typeof omitted)[] = [
    'sapDocs',
    'sarif',
    'odataOperations',
    'correlations',
    'odata',
    'csn',
  ];

  while (text.length > budget) {
    let shrunk = false;
    for (const key of shrinkOrder) {
      const list = selected[key];
      if (list.length === 0) continue;
      const nextLen = Math.max(0, list.length - 1);
      omitted[key] = initialCounts[key] - nextLen;
      selected = {
        ...selected,
        [key]: list.slice(0, nextLen),
      };
      section = buildSection(selected, capped, { ...omitted });
      text = JSON.stringify(section);
      shrunk = true;
      break;
    }
    if (!shrunk) {
      // Drop optional verbose fields via diagnostics-only section
      section = {
        ...section,
        csn: [],
        odata: [],
        odataOperations: [],
        sarif: [],
        sapDocs: [],
        correlations: [],
        omittedByBudget: {
          csn: initialCounts.csn,
          odata: initialCounts.odata,
          odataOperations: initialCounts.odataOperations,
          sarif: initialCounts.sarif,
          sapDocs: initialCounts.sapDocs,
          correlations: initialCounts.correlations,
        },
        diagnostics: [
          ...section.diagnostics,
          {
            code: 'INTELLIGENCE_BUDGET_EXHAUSTED',
            severity: 'warning',
            message: 'Intelligence evidence omitted to satisfy character budget',
          },
        ],
      };
      break;
    }
  }

  return section;
}
