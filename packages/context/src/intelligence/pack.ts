import type {
  IntelligenceCapHandlerItem,
  IntelligenceContextSection,
  IntelligenceCsnItem,
  IntelligenceSelectionCap,
  IntelligenceSelectionLimits,
  PassiveIntelligenceContribution,
} from './types.js';
import {
  DEFAULT_INTELLIGENCE_BUDGET_CAP,
  DEFAULT_INTELLIGENCE_BUDGET_FLOOR,
  DEFAULT_INTELLIGENCE_BUDGET_SHARE,
  DEFAULT_INTELLIGENCE_SELECTION_LIMITS,
  DEFAULT_MAX_CAP_HANDLERS,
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

type OmittedCounts = {
  csn: number;
  odata: number;
  odataOperations: number;
  sarif: number;
  sapDocs: number;
  correlations: number;
  capHandlers: number;
};

function buildSection(
  selected: PassiveIntelligenceContribution,
  limits: IntelligenceSelectionCap,
  omitted: OmittedCounts,
): IntelligenceContextSection {
  const { capHandlers: omittedHandlers, ...omittedBase } = omitted;
  const { maxCapHandlers, ...limitsBase } = limits;
  const withHandlers = selected.capHandlers !== undefined;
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
    ...(withHandlers ? { capHandlers: selected.capHandlers } : {}),
    diagnostics: selected.diagnostics,
    notes: selected.notes,
    omittedByBudget: withHandlers ? { ...omittedBase, capHandlers: omittedHandlers } : omittedBase,
    limits: withHandlers
      ? { ...limitsBase, maxCapHandlers: maxCapHandlers ?? DEFAULT_MAX_CAP_HANDLERS }
      : limitsBase,
    untrustedSourceData: true,
    analysisCompleted: false,
    importedClaimsAreNotVerifiedFacts: true,
  };
}

const COMPACT_LINEAGE_ENTRIES_PER_ITEM = 6;

const LINEAGE_KIND_PRIORITY: readonly string[] = [
  'includes-aspect',
  'projected-from',
  'redirected-to',
  'contributed-by-extension',
  'uses-type',
  'association-target',
];

function lineageKindRank(kind: string): number {
  const index = LINEAGE_KIND_PRIORITY.indexOf(kind);
  return index === -1 ? LINEAGE_KIND_PRIORITY.length : index;
}

function originRank(resolution: string): number {
  return resolution === 'ambiguous' || resolution === 'unresolved' ? 0 : 1;
}

/**
 * Drops per-definition lineage prose and direct/exact element origins, which
 * carry no lineage beyond the definition itself, and caps the remaining
 * entries per definition. Applied before any provider list is shortened so
 * verbose CSN lineage cannot crowd out OData evidence.
 */
function compactCsnLineageDetail(
  csn: readonly IntelligenceCsnItem[],
): { readonly csn: IntelligenceCsnItem[]; readonly changed: boolean } {
  let changed = false;
  const out = csn.map((item) => {
    if (!item.elementOrigins && !item.lineage) return item;
    changed = true;
    const indirect = (item.elementOrigins ?? [])
      .filter((o) => !(o.originKind === 'direct' && o.resolution === 'exact'))
      .map((o, index) => ({ o, index }))
      .sort((a, b) => originRank(a.o.resolution) - originRank(b.o.resolution) || a.index - b.index)
      .map(({ o }) => o);
    const allLineage = (item.lineage ?? [])
      .map((e, index) => ({ e, index }))
      .sort((a, b) => lineageKindRank(a.e.kind) - lineageKindRank(b.e.kind) || a.index - b.index)
      .map(({ e }) => e);
    const origins = indirect
      .slice(0, COMPACT_LINEAGE_ENTRIES_PER_ITEM)
      .map(({ reason: _reason, ...rest }) => rest);
    const lineage = allLineage
      .slice(0, COMPACT_LINEAGE_ENTRIES_PER_ITEM)
      .map(({ reason: _reason, ...rest }) => rest);
    const dropped =
      (item.lineageDetailOmitted ?? 0) +
      (indirect.length - origins.length) +
      (allLineage.length - lineage.length);
    const { elementOrigins: _origins, lineage: _lineage, ...base } = item;
    return {
      ...base,
      ...(origins.length > 0 ? { elementOrigins: origins } : {}),
      ...(lineage.length > 0 ? { lineage } : {}),
      ...(dropped > 0 ? { lineageDetailOmitted: dropped } : {}),
    };
  });
  return { csn: out, changed };
}

/** Drops handler prose, related-model hints, and request-field lists before any handler is dropped. */
function compactCapHandlerDetail(
  items: readonly IntelligenceCapHandlerItem[] | undefined,
): IntelligenceCapHandlerItem[] | undefined {
  if (!items) return undefined;
  return items.map(({ reason: _reason, related: _related, reqDataFields: _fields, serviceCandidates, ...rest }) => ({
    ...rest,
    ...(serviceCandidates ? { serviceCandidates: serviceCandidates.slice(0, 2) } : {}),
  }));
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
    maxCapHandlers: limits?.maxCapHandlers ?? DEFAULT_MAX_CAP_HANDLERS,
  };

  let selected = selectTaskRelevantIntelligence(contribution, seeds, capped);
  const initialCounts = {
    csn: selected.csn.length,
    odata: selected.odata.length,
    odataOperations: selected.odataOperations.length,
    sarif: selected.sarif.length,
    sapDocs: selected.sapDocs.length,
    correlations: selected.correlations.length,
    capHandlers: selected.capHandlers?.length ?? 0,
  };

  const omitted: OmittedCounts = {
    csn: 0,
    odata: 0,
    odataOperations: 0,
    sarif: 0,
    sapDocs: 0,
    correlations: 0,
    capHandlers: 0,
  };

  let section = buildSection(selected, capped, omitted);
  let text = JSON.stringify(section);
  const budget = limits?.characterBudget ?? characterBudget;

  if (text.length > budget) {
    const compacted = compactCsnLineageDetail(selected.csn);
    if (compacted.changed) {
      selected = {
        ...selected,
        csn: compacted.csn,
        diagnostics: [
          ...selected.diagnostics,
          {
            code: 'INTELLIGENCE_LINEAGE_DETAIL_COMPACTED',
            severity: 'info',
            message:
              'CSN lineage reasons and direct element origins omitted to satisfy character budget',
          },
        ],
      };
      section = buildSection(selected, capped, omitted);
      text = JSON.stringify(section);
    }
  }

  if (text.length > budget && selected.capHandlers && selected.capHandlers.length > 0) {
    selected = {
      ...selected,
      capHandlers: compactCapHandlerDetail(selected.capHandlers),
      diagnostics: [
        ...selected.diagnostics,
        {
          code: 'INTELLIGENCE_CAP_HANDLER_DETAIL_COMPACTED',
          severity: 'info',
          message: 'CAP handler reasons, related-model hints, and request fields omitted to satisfy character budget',
        },
      ],
    };
    section = buildSection(selected, capped, omitted);
    text = JSON.stringify(section);
  }

  const shrinkOrder: (keyof OmittedCounts)[] = [
    'sapDocs',
    'sarif',
    'odataOperations',
    'correlations',
    'odata',
    'capHandlers',
    'csn',
  ];

  while (text.length > budget) {
    let shrunk = false;
    for (const key of shrinkOrder) {
      const list = selected[key] ?? [];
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
        ...(section.capHandlers ? { capHandlers: [] } : {}),
        omittedByBudget: {
          csn: initialCounts.csn,
          odata: initialCounts.odata,
          odataOperations: initialCounts.odataOperations,
          sarif: initialCounts.sarif,
          sapDocs: initialCounts.sapDocs,
          correlations: initialCounts.correlations,
          ...(section.capHandlers ? { capHandlers: initialCounts.capHandlers } : {}),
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
