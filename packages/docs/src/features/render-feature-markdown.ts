import { validateDocumentationArtifact } from '../validate.js';
import type {
  BusinessRuleRecord,
  DocumentationArtifact,
  DocumentationSnapshot,
  FeatureRecord,
  ObservationRelevanceKind,
} from '../types.js';
import { isBusinessOrientedRelevance, isTechnicalRelevance } from './relevance.js';

export interface RenderFeatureMarkdownOptions {
  readonly featureId: string;
  readonly view: 'summary' | 'detailed';
}

function escapeMd(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function bullet(items: readonly string[] | undefined): string {
  if (!items || items.length === 0) return '- _(none)_';
  return items.map((item) => `- ${escapeMd(item)}`).join('\n');
}

function ruleLine(rule: BusinessRuleRecord): string {
  return `- \`${rule.id}\` [${rule.relevance ?? rule.category}] ${escapeMd(rule.description)}`;
}

/**
 * Deterministic feature-focused Markdown. No LLM. No invented business intent.
 */
export function renderFeatureMarkdown(
  input: DocumentationArtifact | DocumentationSnapshot,
  options: RenderFeatureMarkdownOptions,
): string {
  const artifact: DocumentationArtifact =
    'snapshot' in input && input.snapshot
      ? validateDocumentationArtifact(input)
      : validateDocumentationArtifact({ snapshot: input });
  const snap = artifact.snapshot;
  const feature = snap.features.find((f) => f.id === options.featureId);
  if (!feature) {
    throw new Error(`Unknown feature id: ${options.featureId}`);
  }

  const rules = snap.businessRules.filter((r) => feature.businessRuleIds.includes(r.id));
  const business = rules.filter((r) => r.relevance && isBusinessOrientedRelevance(r.relevance));
  const technical = rules.filter(
    (r) => !r.relevance || isTechnicalRelevance(r.relevance) || r.relevance === 'input-validation',
  );
  // Avoid double-listing: business-oriented first; technical excludes those already listed
  const businessIds = new Set(business.map((r) => r.id));
  const technicalOnly = technical.filter((r) => !businessIds.has(r.id));

  const omittedTechnical = options.view === 'summary' ? technicalOnly.length : 0;
  const omittedByRelevance = countByRelevance(technicalOnly);

  const lines: string[] = [
    `# Feature: ${escapeMd(feature.name)}`,
    '',
    `- **Id:** \`${feature.id}\``,
    `- **Candidate status:** ${feature.candidateStatus ?? 'unspecified'}`,
    `- **Feature kind:** ${feature.featureKind ?? 'feature'}`,
    `- **View:** ${options.view}`,
    `- **Classification:** ${feature.observationClassification}`,
    `- **Confidence:** ${feature.confidence}`,
  ];
  if (feature.parentFeatureId) lines.push(`- **Parent group:** \`${feature.parentFeatureId}\``);
  if (feature.scope) lines.push(`- **Scope:** ${escapeMd(feature.scope)}`);
  lines.push('', escapeMd(feature.description), '');

  lines.push('## Discovery anchors', '', bullet(feature.discoveryAnchorIds), '');
  lines.push('## Discovery reasons', '', bullet(feature.discoveryReasons), '');
  lines.push('## Actors / roles (static metadata)', '', bullet(feature.actors), '');
  lines.push('## Entry points', '', bullet(feature.entryPoints), '');

  lines.push(
    '## Frontend workflow',
    '',
    '_Inferred from static component/hook/API_CALL relationships; not a verified runtime sequence._',
    '',
    bullet(feature.frontendSymbolRefs),
    '',
  );
  lines.push('## API operations', '', bullet(feature.apiOperations), '');
  lines.push('## Backend implementation', '', bullet(feature.backendSymbolRefs), '');
  lines.push('## DTOs', '', bullet(feature.dtoRefs), '');
  lines.push('## Persistence observations', '', bullet(feature.persistenceRefs), '');

  lines.push('## Business-oriented rules', '');
  if (business.length === 0) lines.push('_None classified as business-oriented._', '');
  else lines.push(...[...business].sort((a, b) => a.id.localeCompare(b.id)).map(ruleLine), '');

  if (options.view === 'detailed') {
    lines.push('## Technical observations', '');
    if (technicalOnly.length === 0) lines.push('_None._', '');
    else lines.push(...[...technicalOnly].sort((a, b) => a.id.localeCompare(b.id)).map(ruleLine), '');
  } else {
    lines.push('## Technical observations', '');
    lines.push(
      `_Omitted from summary: ${omittedTechnical} observation(s). ` +
        `Counts by relevance: ${formatCounts(omittedByRelevance)}. ` +
        `Use view=detailed for the full inventory._`,
      '',
    );
  }

  const reqs = snap.requirements.filter((r) => feature.requirementIds.includes(r.id) || r.featureIds.includes(feature.id));
  lines.push('## Approved requirements', '');
  if (reqs.length === 0) {
    lines.push('_No explicitly associated approved requirements._', '');
  } else {
    for (const req of [...reqs].sort((a, b) => a.id.localeCompare(b.id))) {
      lines.push(`- \`${req.id}\` (${req.status}): ${escapeMd(req.statement)}`);
    }
    lines.push('');
  }

  lines.push('## Associated tests', '', bullet(feature.testIds), '');
  lines.push('## Shared dependencies', '', bullet(feature.sharedDependencyRefs), '');
  lines.push('## Unresolved relationships', '', bullet(feature.unresolvedRelationshipNotes), '');
  lines.push('## Source evidence refs', '', bullet(feature.evidenceIds), '');
  lines.push(
    '## Analysis limitations',
    '',
    bullet([
      ...(feature.unresolvedRelationshipNotes ?? []),
      'Discovered candidate only — not an approved feature definition.',
      'Static associations are not runtime guarantees.',
      'Frontend restrictions do not prove backend enforcement.',
      ...snap.analysisLimitations.filter((l) => /F9\.3|feature candidate|runtime/.test(l)).slice(0, 4),
    ]),
    '',
  );

  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

function countByRelevance(
  rules: readonly BusinessRuleRecord[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const rule of rules) {
    const key = rule.relevance ?? 'unresolved-observation';
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

function formatCounts(counts: Record<string, number>): string {
  const keys = Object.keys(counts).sort((a, b) => a.localeCompare(b));
  if (keys.length === 0) return '(none)';
  return keys.map((k) => `${k}=${counts[k]}`).join(', ');
}

export function renderAllFeaturesMarkdown(
  input: DocumentationArtifact | DocumentationSnapshot,
  view: 'summary' | 'detailed' = 'summary',
): string {
  const artifact: DocumentationArtifact =
    'snapshot' in input && input.snapshot
      ? validateDocumentationArtifact(input)
      : validateDocumentationArtifact({ snapshot: input });
  const features = [...artifact.snapshot.features].sort((a, b) => a.id.localeCompare(b.id));
  const parts = features.map((f: FeatureRecord) =>
    renderFeatureMarkdown(artifact, { featureId: f.id, view }),
  );
  return parts.join('\n\n---\n\n');
}

export type { ObservationRelevanceKind };
