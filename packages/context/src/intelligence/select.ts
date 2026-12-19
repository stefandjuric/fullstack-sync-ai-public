import type {
  IntelligenceCapHandlerItem,
  IntelligenceCorrelationItem,
  IntelligenceSelectionCap,
  IntelligenceSelectionLimits,
  PassiveIntelligenceContribution,
} from './types.js';
import { DEFAULT_INTELLIGENCE_SELECTION_LIMITS, DEFAULT_MAX_CAP_HANDLERS } from './types.js';

export interface IntelligenceSelectionSeeds {
  readonly nodeIds?: readonly string[];
  readonly symbols?: readonly string[];
  readonly files?: readonly string[];
  readonly operations?: readonly string[];
  readonly description?: string | null;
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

function shortName(qualified: string): string {
  const parts = qualified.split('.');
  return parts[parts.length - 1] ?? qualified;
}

/**
 * Generic English/API verbs that frequently appear in Capire docs and must not
 * alone associate SAP documentation with unrelated React/ASP.NET tasks.
 */
const WEAK_DESCRIPTION_TOKENS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'that',
  'this',
  'create',
  'update',
  'delete',
  'remove',
  'add',
  'set',
  'get',
  'use',
  'using',
  'store',
  'state',
  'data',
  'model',
  'models',
  'service',
  'services',
  'entity',
  'entities',
  'type',
  'types',
  'action',
  'function',
  'query',
  'list',
  'new',
  'file',
  'path',
  'code',
  'test',
  'tests',
]);

function collectNeedles(seeds: IntelligenceSelectionSeeds): {
  readonly exactQualified: Set<string>;
  readonly tokens: Set<string>;
  readonly files: Set<string>;
} {
  const exactQualified = new Set<string>();
  const tokens = new Set<string>();
  const files = new Set<string>();

  for (const id of seeds.nodeIds ?? []) {
    tokens.add(normalizeToken(id));
    exactQualified.add(id);
  }
  for (const sym of seeds.symbols ?? []) {
    const n = normalizeToken(sym);
    tokens.add(n);
    tokens.add(normalizeToken(shortName(sym)));
    if (sym.includes('.')) exactQualified.add(sym);
  }
  for (const file of seeds.files ?? []) {
    files.add(file.replace(/\\/g, '/'));
    tokens.add(normalizeToken(file));
  }
  for (const op of seeds.operations ?? []) {
    tokens.add(normalizeToken(op));
  }
  if (seeds.description) {
    for (const part of seeds.description.split(/[^A-Za-z0-9_.-]+/)) {
      const token = normalizeToken(part);
      if (part.length >= 3 && !WEAK_DESCRIPTION_TOKENS.has(token)) {
        tokens.add(token);
      }
    }
  }
  return { exactQualified, tokens, files };
}

function scoreName(qualified: string, needles: ReturnType<typeof collectNeedles>): number {
  const q = normalizeToken(qualified);
  const short = normalizeToken(shortName(qualified));
  if (needles.exactQualified.has(qualified) || needles.exactQualified.has(q)) return 100;
  if (needles.tokens.has(q)) return 80;
  if (needles.tokens.has(short) && short.length >= 4) return 40;
  for (const t of needles.tokens) {
    if (t.length >= 4 && (q.includes(t) || short.includes(t))) return 20;
  }
  return 0;
}

function mergeLimits(limits?: IntelligenceSelectionLimits): IntelligenceSelectionCap {
  return {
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
    ...(limits?.maxCapHandlers !== undefined ? { maxCapHandlers: limits.maxCapHandlers } : {}),
  };
}

const HANDLER_RESOLUTION_RANK: Readonly<Record<string, number>> = {
  exact: 0,
  wildcard: 1,
  inferred: 2,
  ambiguous: 3,
  unresolved: 4,
};

function scoreHandler(item: IntelligenceCapHandlerItem, needles: ReturnType<typeof collectNeedles>): number {
  let score = 0;
  for (const name of [item.target, item.operation, item.service]) {
    if (name) score = Math.max(score, scoreName(name, needles));
  }
  if (item.related?.projectionSource) {
    score = Math.max(score, Math.floor(scoreName(item.related.projectionSource, needles) * 0.9));
  }
  for (const file of [item.file, item.callback.file]) {
    if (file && needles.files.has(file)) score = Math.max(score, 90);
  }
  // Custom event names (actions, functions, events) refine an already-related handler.
  if (score > 0 && item.event && item.event.length >= 4 && needles.tokens.has(normalizeToken(item.event))) {
    score += 5;
  }
  return score;
}

function selectCapHandlers(
  all: readonly IntelligenceCapHandlerItem[],
  needles: ReturnType<typeof collectNeedles>,
  hasNeedles: boolean,
  max: number,
): IntelligenceCapHandlerItem[] {
  const scored = all
    .map((item) => ({ item, score: scoreHandler(item, needles) }))
    .filter((x) => (hasNeedles ? x.score > 0 : true))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (HANDLER_RESOLUTION_RANK[a.item.resolution] ?? 5) - (HANDLER_RESOLUTION_RANK[b.item.resolution] ?? 5) ||
        a.item.file.localeCompare(b.item.file) ||
        a.item.startLine - b.item.startLine ||
        a.item.startColumn - b.item.startColumn ||
        a.item.bindingId.localeCompare(b.item.bindingId),
    );
  return scored.slice(0, hasNeedles ? max : Math.min(8, max)).map((x) => x.item);
}

/**
 * Task-aware bounded selection. Prefers exact qualified identities over short-name matches.
 * Does not treat inferred correlations as verified graph edges.
 */
export function selectTaskRelevantIntelligence(
  contribution: PassiveIntelligenceContribution,
  seeds: IntelligenceSelectionSeeds,
  limits?: IntelligenceSelectionLimits,
): PassiveIntelligenceContribution {
  const capped = mergeLimits(limits);
  const needles = collectNeedles(seeds);
  const hasNeedles =
    needles.exactQualified.size > 0 || needles.tokens.size > 0 || needles.files.size > 0;

  let scoredCsn = contribution.csn
    .map((item) => {
      const direct = scoreName(item.qualifiedName, needles);
      let score = direct;
      // F15.4: also score projection/include/lineage identities for CAP tasks.
      if (item.projectionSource) {
        score = Math.max(score, Math.floor(scoreName(item.projectionSource, needles) * 0.95));
      }
      for (const inc of item.includes ?? []) {
        score = Math.max(score, Math.floor(scoreName(inc, needles) * 0.9));
      }
      for (const origin of item.elementOrigins ?? []) {
        if (origin.originQualifiedName) {
          score = Math.max(
            score,
            Math.floor(scoreName(origin.originQualifiedName, needles) * 0.85),
          );
        }
      }
      const exactSubject =
        needles.exactQualified.has(item.qualifiedName) ||
        needles.exactQualified.has(normalizeToken(item.qualifiedName))
          ? 1
          : 0;
      return { item, score, exactSubject, direct };
    })
    .filter((x) => (hasNeedles ? x.score > 0 : true))
    .sort(
      (a, b) =>
        b.exactSubject - a.exactSubject ||
        b.direct - a.direct ||
        b.score - a.score ||
        a.item.qualifiedName.localeCompare(b.item.qualifiedName),
    );
  // Prefer exact qualified hits over ambiguous short-name matches.
  if (scoredCsn.some((x) => x.score >= 80)) {
    scoredCsn = scoredCsn.filter((x) => x.score >= 80);
  }

  let csn = scoredCsn.slice(0, capped.maxCsn).map((x) => x.item);
  if (csn.length === 0 && contribution.csn.length > 0 && !hasNeedles) {
    csn = contribution.csn.slice(0, Math.min(8, capped.maxCsn));
  }

  const scoredOData = contribution.odata
    .map((item) => ({ item, score: scoreName(item.qualifiedName, needles) }))
    .filter((x) => (hasNeedles ? x.score > 0 : true))
    .sort((a, b) => b.score - a.score || a.item.qualifiedName.localeCompare(b.item.qualifiedName));
  let odata = scoredOData.slice(0, capped.maxOData).map((x) => x.item);
  if (odata.length === 0 && !hasNeedles) {
    odata = contribution.odata.slice(0, Math.min(8, capped.maxOData));
  }

  const scoredOps = contribution.odataOperations
    .map((item) => ({
      item,
      score: Math.max(scoreName(item.signature, needles), scoreName(item.name, needles)),
    }))
    .filter((x) => (hasNeedles ? x.score > 0 : true))
    .sort((a, b) => b.score - a.score || a.item.signature.localeCompare(b.item.signature));
  let odataOperations = scoredOps.slice(0, capped.maxODataOperations).map((x) => x.item);
  if (odataOperations.length === 0 && !hasNeedles) {
    odataOperations = contribution.odataOperations.slice(
      0,
      Math.min(8, capped.maxODataOperations),
    );
  }

  const scoredSarif = contribution.sarif
    .map((item) => {
      let score = 0;
      if (item.file) {
        const norm = item.file.replace(/\\/g, '/');
        if (needles.files.has(norm)) score += 90;
        for (const f of needles.files) {
          if (norm.endsWith(f) || f.endsWith(norm)) score += 70;
        }
      }
      score += scoreName(item.ruleId ?? '', needles);
      score += scoreName(item.message.slice(0, 80), needles) > 0 ? 10 : 0;
      return { item, score };
    })
    .filter((x) => (hasNeedles ? x.score > 0 : true))
    .sort((a, b) => b.score - a.score || a.item.findingId.localeCompare(b.item.findingId));
  let sarif = scoredSarif.slice(0, capped.maxSarif).map((x) => x.item);
  if (sarif.length === 0 && !hasNeedles) {
    sarif = contribution.sarif.slice(0, Math.min(8, capped.maxSarif));
  }

  // Sap docs require stronger relevance than weak substring hits (score 20) so
  // unrelated FE/BE tasks (e.g. Zustand "create") do not retain Capire noise.
  const scoredSapDocs = contribution.sapDocs
    .map((item) => ({
      item,
      score: Math.max(
        scoreName(item.title, needles),
        scoreName(item.headingPath ?? '', needles),
        scoreName(item.excerpt.slice(0, 120), needles),
      ),
    }))
    .filter((x) => (hasNeedles ? x.score >= 40 : true))
    .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
  let sapDocs = scoredSapDocs.slice(0, capped.maxSapDocs).map((x) => x.item);
  if (sapDocs.length === 0 && !hasNeedles) {
    sapDocs = contribution.sapDocs.slice(0, Math.min(6, capped.maxSapDocs));
  }

  const selectedIds = new Set<string>([
    ...csn.map((c) => c.id),
    ...csn.map((c) => c.qualifiedName),
    ...odata.map((o) => o.id),
    ...odata.map((o) => o.qualifiedName),
    ...odataOperations.map((o) => o.signature),
    ...sarif.map((s) => s.findingId),
  ]);

  const correlations = expandCorrelations(
    contribution.correlations,
    selectedIds,
    capped.maxCorrelations,
    capped.maxCorrelationDepth,
  );

  const capHandlers = contribution.capHandlers
    ? selectCapHandlers(contribution.capHandlers, needles, hasNeedles, capped.maxCapHandlers ?? DEFAULT_MAX_CAP_HANDLERS)
    : undefined;

  const diagnostics = [...contribution.diagnostics];
  if (hasNeedles && csn.length === 0 && contribution.csn.length > 0) {
    diagnostics.push({
      code: 'INTELLIGENCE_NO_CSN_MATCH',
      severity: 'info',
      message: 'No CSN definitions matched task seeds (avoided short-name false associations).',
    });
  }

  return {
    ...contribution,
    csn,
    odata,
    odataOperations,
    sarif,
    sapDocs,
    correlations,
    ...(capHandlers ? { capHandlers } : {}),
    diagnostics,
  };
}

function expandCorrelations(
  all: readonly IntelligenceCorrelationItem[],
  seedIds: Set<string>,
  maxRecords: number,
  maxDepth: number,
): IntelligenceCorrelationItem[] {
  const byId = new Map(all.map((c) => [c.id, c]));
  const selected: IntelligenceCorrelationItem[] = [];
  const seen = new Set<string>();
  const queue: { id: string; depth: number }[] = [];

  for (const c of all) {
    if (
      seedIds.has(c.sourceEvidenceId) ||
      seedIds.has(c.targetEvidenceId) ||
      [...seedIds].some(
        (s) =>
          c.sourceEvidenceId.includes(s) ||
          c.targetEvidenceId.includes(s) ||
          c.reason.toLowerCase().includes(s.toLowerCase()),
      )
    ) {
      queue.push({ id: c.id, depth: 0 });
    }
  }

  // Deterministic order
  queue.sort((a, b) => a.id.localeCompare(b.id));

  while (queue.length > 0 && selected.length < maxRecords) {
    const next = queue.shift()!;
    if (seen.has(next.id)) continue;
    seen.add(next.id);
    const item = byId.get(next.id);
    if (!item) continue;
    selected.push(item);
    if (next.depth >= maxDepth) continue;
    for (const c of all) {
      if (seen.has(c.id)) continue;
      if (
        c.sourceEvidenceId === item.sourceEvidenceId ||
        c.sourceEvidenceId === item.targetEvidenceId ||
        c.targetEvidenceId === item.sourceEvidenceId ||
        c.targetEvidenceId === item.targetEvidenceId
      ) {
        queue.push({ id: c.id, depth: next.depth + 1 });
      }
    }
    queue.sort((a, b) => a.id.localeCompare(b.id));
  }

  if (selected.length === 0 && seedIds.size === 0) {
    return [...all]
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, Math.min(8, maxRecords));
  }

  return selected.sort((a, b) => a.id.localeCompare(b.id));
}
