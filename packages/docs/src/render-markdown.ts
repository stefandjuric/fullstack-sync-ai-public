import { validateDocumentationArtifact } from './validate.js';
import type {
  ApprovedRequirement,
  BusinessRuleRecord,
  DocumentationArtifact,
  DocumentationSnapshot,
  EvidenceReference,
  FeatureRecord,
  ObservationClassification,
  TestReference,
} from './types.js';

function labelClassification(value: ObservationClassification): string {
  switch (value) {
    case 'observed':
      return 'OBSERVED';
    case 'inferred':
      return 'INFERRED';
    case 'unknown':
      return 'UNKNOWN';
    case 'unresolved':
      return 'UNRESOLVED';
    default: {
      const _exhaustive: never = value;
      return _exhaustive;
    }
  }
}

function escapeMd(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function bullet(items: readonly string[] | undefined, indent = ''): string {
  if (!items || items.length === 0) return `${indent}- _(none)_`;
  return items.map((item) => `${indent}- ${escapeMd(item)}`).join('\n');
}

function renderFeature(feature: FeatureRecord): string {
  const lines = [
    `### ${escapeMd(feature.name)}`,
    '',
    `- **Id:** \`${feature.id}\``,
    `- **Revision:** ${feature.revision}`,
    `- **Classification:** ${labelClassification(feature.observationClassification)}`,
    `- **Confidence:** ${feature.confidence}`,
  ];
  if (feature.domain) lines.push(`- **Domain:** ${escapeMd(feature.domain)}`);
  if (feature.module) lines.push(`- **Module:** ${escapeMd(feature.module)}`);
  if (feature.scope) lines.push(`- **Scope:** ${escapeMd(feature.scope)}`);
  lines.push('', escapeMd(feature.description), '');
  lines.push('#### Entry points', '', bullet(feature.entryPoints), '');
  lines.push('#### Actors', '', bullet(feature.actors), '');
  lines.push('#### Frontend references', '', bullet(feature.frontendSymbolRefs), '');
  lines.push('#### Backend references', '', bullet(feature.backendSymbolRefs), '');
  lines.push('#### API operations', '', bullet(feature.apiOperations), '');
  lines.push('#### DTOs / persistence', '', bullet(feature.dtoRefs), '');
  lines.push(bullet(feature.persistenceRefs), '');
  lines.push('#### Associated business rules', '', bullet(feature.businessRuleIds), '');
  lines.push('#### Associated requirements', '', bullet(feature.requirementIds), '');
  lines.push('#### Associated tests', '', bullet(feature.testIds), '');
  lines.push('#### Evidence', '', bullet(feature.evidenceIds), '');
  return lines.join('\n');
}

function renderRule(rule: BusinessRuleRecord): string {
  const lines = [
    `### ${escapeMd(rule.id)}`,
    '',
    `- **Category:** ${rule.category}`,
    `- **Classification:** ${labelClassification(rule.observationClassification)}`,
    `- **Confidence:** ${rule.confidence}`,
    `- **Approval:** ${rule.approvalStatus} (observations are never approved requirements)`,
    '',
    escapeMd(rule.description),
    '',
  ];
  if (rule.trigger) lines.push(`- **Trigger:** ${escapeMd(rule.trigger)}`);
  if (rule.preconditions?.length) {
    lines.push('- **Preconditions:**', bullet(rule.preconditions, '  '));
  }
  if (rule.condition) {
    if (rule.condition.kind === 'opaque') {
      lines.push(
        `- **Condition:** opaque (see evidence ${rule.condition.evidenceIds.join(', ')})`,
      );
    } else {
      lines.push(
        `- **Condition:** \`${rule.condition.kind}\` ${rule.condition.subject ?? ''} ${rule.condition.value ?? ''} ${rule.condition.raw ?? ''}`.trim(),
      );
    }
  }
  if (rule.observedOutcome) lines.push(`- **Observed outcome:** ${escapeMd(rule.observedOutcome)}`);
  if (rule.rejectionOutcome) {
    lines.push(`- **Rejection / alternative:** ${escapeMd(rule.rejectionOutcome)}`);
  }
  if (rule.actor) lines.push(`- **Actor:** ${escapeMd(rule.actor)}`);
  lines.push('- **Features:**', bullet(rule.featureIds, '  '));
  lines.push('- **Evidence:**', bullet(rule.evidenceIds, '  '));
  if (rule.analysisLimitations?.length) {
    lines.push('- **Limitations:**', bullet(rule.analysisLimitations, '  '));
  }
  lines.push('');
  return lines.join('\n');
}

function renderRequirement(req: ApprovedRequirement): string {
  const lines = [
    `### ${escapeMd(req.id)}`,
    '',
    `- **Status:** ${req.status}`,
    `- **Revision:** ${req.revision}`,
    '',
    escapeMd(req.statement),
    '',
    '#### Acceptance criteria',
    '',
    bullet(req.acceptanceCriteria),
    '',
  ];
  if (req.approval) {
    lines.push(
      '#### Approval provenance',
      '',
      `- **Approved by:** ${escapeMd(req.approval.approvedBy)}`,
      `- **Approved at:** ${escapeMd(req.approval.approvedAt)}`,
      `- **Source:** ${req.approval.source}`,
    );
    if (req.approval.note) lines.push(`- **Note:** ${escapeMd(req.approval.note)}`);
    lines.push('');
  } else {
    lines.push('_No approval provenance (not an approved requirement)._', '');
  }
  lines.push('#### Related features', '', bullet(req.featureIds), '');
  lines.push('#### Related business rules', '', bullet(req.businessRuleIds), '');
  lines.push('#### Related tests', '', bullet(req.testIds), '');
  return lines.join('\n');
}

function renderEvidence(ev: EvidenceReference): string {
  const lines = [
    `- \`${ev.id}\` (${ev.kind}, ${ev.directness}, freshness=${ev.freshness}, confidence=${ev.confidence})`,
  ];
  if (ev.file) lines.push(`  - file: \`${escapeMd(ev.file)}\``);
  if (ev.symbolName) lines.push(`  - symbol: \`${escapeMd(ev.symbolName)}\``);
  if (ev.graphNodeId) lines.push(`  - graphNodeId: \`${ev.graphNodeId}\``);
  if (ev.sourceChunkId) lines.push(`  - sourceChunkId: \`${ev.sourceChunkId}\``);
  if (ev.span) {
    lines.push(
      `  - span: ${ev.span.startLine}:${ev.span.startColumn}-${ev.span.endLine}:${ev.span.endColumn}`,
    );
  }
  if (ev.contentHash) lines.push(`  - contentHash: \`${ev.contentHash}\``);
  if (ev.freshness === 'stale') lines.push(`  - **STALE** ${ev.note ?? ev.unresolvedReason ?? ''}`);
  if (ev.redactedExcerpt) {
    lines.push('  - redacted excerpt (untrusted source data):');
    lines.push('    ```');
    lines.push(`    ${escapeMd(ev.redactedExcerpt)}`);
    lines.push('    ```');
  }
  return lines.join('\n');
}

function renderTest(test: TestReference): string {
  return [
    `- \`${test.id}\` — ${escapeMd(test.framework)} \`${escapeMd(test.file)}\` :: \`${escapeMd(test.symbolName)}\``,
    `  - coverageClaim: ${test.coverageClaim}`,
    `  - confidence: ${test.confidence}`,
    `  - features: ${(test.featureIds.length ? test.featureIds : ['_(none)_']).join(', ')}`,
    `  - rules: ${(test.ruleIds.length ? test.ruleIds : ['_(none)_']).join(', ')}`,
    `  - requirements: ${(test.requirementIds.length ? test.requirementIds : ['_(none)_']).join(', ')}`,
  ].join('\n');
}

/**
 * Deterministic Markdown renderer. Validates first. No LLM.
 * Identical validated input → identical output.
 */
export function renderDocumentationMarkdown(input: DocumentationArtifact | DocumentationSnapshot): string {
  const artifact: DocumentationArtifact =
    'snapshot' in input && input.snapshot
      ? validateDocumentationArtifact(input)
      : validateDocumentationArtifact({ snapshot: input });
  const snap = artifact.snapshot;

  const sections: string[] = [
    `# Living Documentation — ${escapeMd(snap.identity.projectName)}`,
    '',
    `- **Schema:** ${snap.schemaVersion}`,
    `- **Documentation revision:** ${snap.documentationRevision}`,
    `- **Project id:** \`${snap.identity.projectId}\``,
    `- **Source snapshot:** \`${snap.identity.sourceSnapshotId}\``,
    `- **Graph schema:** ${snap.identity.graphSchemaVersion}`,
    `- **Created at:** ${snap.createdAt}`,
    '',
    '> Labels: **OBSERVED** = static implementation evidence; **INFERRED** = incomplete/indirect;',
    '> **APPROVED** requirements are normative and never auto-derived from observations;',
    '> **UNRESOLVED/UNKNOWN** must not be treated as proof of absence.',
    '',
    '## Feature overview',
    '',
  ];

  if (snap.features.length === 0) sections.push('_No features._', '');
  else for (const feature of [...snap.features].sort((a, b) => a.id.localeCompare(b.id))) {
    sections.push(renderFeature(feature));
  }

  sections.push('## Observed implementation behavior', '');
  const observed = snap.businessRules.filter((r) => r.observationClassification === 'observed');
  if (observed.length === 0) sections.push('_No observed rules._', '');
  else for (const rule of [...observed].sort((a, b) => a.id.localeCompare(b.id))) {
    sections.push(renderRule(rule));
  }

  sections.push('## Inferred / unresolved behavior', '');
  const other = snap.businessRules.filter((r) => r.observationClassification !== 'observed');
  if (other.length === 0) sections.push('_None._', '');
  else for (const rule of [...other].sort((a, b) => a.id.localeCompare(b.id))) {
    sections.push(renderRule(rule));
  }

  sections.push('## Approved requirements', '');
  if (snap.requirements.length === 0) sections.push('_No requirements._', '');
  else for (const req of [...snap.requirements].sort((a, b) => a.id.localeCompare(b.id))) {
    sections.push(renderRequirement(req));
  }

  sections.push('## Business rules (all)', '');
  if (snap.businessRules.length === 0) sections.push('_None._', '');
  else for (const rule of [...snap.businessRules].sort((a, b) => a.id.localeCompare(b.id))) {
    sections.push(renderRule(rule));
  }

  sections.push('## Associated tests', '');
  if (snap.tests.length === 0) sections.push('_None._', '');
  else for (const test of [...snap.tests].sort((a, b) => a.id.localeCompare(b.id))) {
    sections.push(renderTest(test), '');
  }

  sections.push('## Source evidence', '');
  if (snap.evidence.length === 0) sections.push('_None._', '');
  else for (const ev of [...snap.evidence].sort((a, b) => a.id.localeCompare(b.id))) {
    sections.push(renderEvidence(ev));
  }
  sections.push('');

  sections.push('## Traceability relationships', '');
  if (snap.relationships.length === 0) sections.push('_None._', '');
  else {
    for (const rel of [...snap.relationships].sort((a, b) => a.id.localeCompare(b.id))) {
      sections.push(
        `- \`${rel.id}\` ${rel.kind}: \`${rel.fromId}\` → \`${rel.toId}\` (${rel.origin}, ${rel.confidence}${rel.claimsRequirementSatisfaction ? ', claimsSatisfaction' : ''})`,
      );
    }
    sections.push('');
  }

  sections.push('## Unresolved observations', '');
  sections.push(bullet(snap.unresolvedNotes), '');

  sections.push('## Diagnostics', '');
  if (snap.diagnostics.length === 0) sections.push('_None._', '');
  else {
    for (const d of [...snap.diagnostics].sort((a, b) => a.code.localeCompare(b.code))) {
      sections.push(`- **${d.severity}** \`${d.code}\`: ${escapeMd(d.message)}`);
    }
    sections.push('');
  }

  sections.push('## Analysis limitations', '');
  sections.push(bullet(snap.analysisLimitations), '');

  return sections.join('\n').replace(/\n{3,}/g, '\n\n');
}
