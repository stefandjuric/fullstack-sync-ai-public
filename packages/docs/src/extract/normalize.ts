import { createHash } from 'node:crypto';
import { redactSourceText } from '@fssync/core';
import type { FrontendRuleObservation } from '@fssync/react-analyzer';
import {
  businessRuleLogicalId,
  conditionFingerprint,
  evidenceLogicalId,
  relationshipLogicalId,
} from '../identity.js';
import type {
  BusinessRuleCategory,
  BusinessRuleRecord,
  DocumentationRelationship,
  EvidenceReference,
  ObservationClassification,
  StructuredCondition,
} from '../types.js';

export interface NormalizedRuleBundle {
  readonly rules: BusinessRuleRecord[];
  readonly evidence: EvidenceReference[];
  readonly relationships: DocumentationRelationship[];
}

export interface BackendRawObservation {
  readonly id: string;
  readonly source: 'roslyn-business-rule' | 'roslyn-auth' | 'dto-validation' | 'fluent-validation' | 'static-auth' | 'ef-constraint';
  readonly category: BusinessRuleCategory;
  readonly classification: ObservationClassification;
  readonly confidence: 'high' | 'medium' | 'low' | 'unknown';
  readonly description: string;
  readonly conditionText: string;
  readonly outcome?: string;
  readonly rejectionOutcome?: string;
  readonly actor?: string;
  readonly ownerSymbol?: string;
  readonly file: string;
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
  readonly evidenceLines: readonly string[];
  readonly sourceFileHash?: string;
  readonly limitations: readonly string[];
  readonly graphNodeId?: string;
  readonly declaredOnly?: boolean;
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function mapClassification(
  value: string | undefined,
): ObservationClassification {
  if (value === 'observed') return 'observed';
  if (value === 'inferred') return 'inferred';
  if (value === 'unresolved' || value === 'ambiguous') return 'unresolved';
  return 'inferred';
}

function tryStructuredCondition(text: string): StructuredCondition | undefined {
  const trimmed = text.trim();
  const cmp = trimmed.match(/^([\w.]+)\s*(===|!==|==|!=|<=|>=|<|>)\s*(.+)$/);
  if (cmp) {
    return {
      kind: cmp[2] === '!==' || cmp[2] === '!=' ? 'not-equals' : 'equals',
      subject: cmp[1],
      value: cmp[3]?.trim(),
      raw: trimmed,
    };
  }
  if (/^![\w.]+$/.test(trimmed) || /IsNullOrWhiteSpace|!\w+/.test(trimmed)) {
    return { kind: 'falsy', subject: trimmed.replace(/^!/, ''), raw: trimmed };
  }
  if (/\|\||&&/.test(trimmed)) {
    return { kind: 'custom', raw: trimmed };
  }
  return { kind: 'custom', raw: trimmed };
}

export function normalizeFrontendObservation(
  obs: FrontendRuleObservation,
  sourceSnapshotId: string,
): NormalizedRuleBundle {
  const category: BusinessRuleCategory =
    obs.kind === 'ui-loading-guard'
      ? 'workflow-prerequisite'
      : obs.categoryHint === 'validation'
        ? 'validation'
        : obs.categoryHint === 'authorization'
          ? 'authorization'
          : obs.categoryHint === 'unresolved'
            ? 'unresolved'
            : obs.presentationalGuard
              ? 'other'
              : obs.categoryHint === 'workflow-prerequisite'
                ? 'workflow-prerequisite'
                : 'other';

  const redacted = redactSourceText(obs.evidenceText);
  const evidenceId = evidenceLogicalId({
    kind: 'file-span',
    sourceSnapshotId,
    file: obs.file,
    symbolName: obs.symbolName ?? undefined,
    contentHash: obs.contentHash,
  });

  const evidence: EvidenceReference = {
    id: evidenceId,
    kind: 'file-span',
    directness: obs.classification === 'observed' ? 'direct' : 'unresolved',
    confidence: obs.confidence,
    freshness: 'current',
    file: obs.file,
    symbolName: obs.symbolName ?? undefined,
    span: {
      startLine: obs.startLine,
      startColumn: obs.startColumn,
      endLine: obs.endLine,
      endColumn: obs.endColumn,
    },
    contentHash: obs.contentHash,
    sourceFileHash: obs.sourceFileHash,
    sourceSnapshotId,
    untrustedSourceData: true,
    redactedExcerpt: redacted.slice(0, 400),
    redacted: redacted !== obs.evidenceText,
    note: obs.presentationalGuard
      ? 'Presentational/loading interaction restriction'
      : undefined,
  };

  // Site-distinguish identical condition text observed on different properties/files
  // so Zod field constraints and sibling UI guards do not collapse incorrectly.
  // conditionFingerprint ignores description when structured is set, so bake the
  // site salt into a dedicated fingerprint-only structured raw string.
  const siteKey = `${obs.kind}:${obs.file}:${obs.symbolName ?? ''}:${obs.conditionText}`;
  const fp = conditionFingerprint({
    structured: { kind: 'custom', raw: siteKey },
    description: siteKey,
  });
  const ruleId = businessRuleLogicalId({
    category,
    featureIds: [],
    conditionFingerprint: fp,
    evidenceContentHashes: [obs.contentHash],
  });

  const classification: ObservationClassification =
    obs.kind === 'unresolved-comment-claim'
      ? 'unresolved'
      : mapClassification(obs.classification);

  const rule: BusinessRuleRecord = {
    id: ruleId,
    revision: 1,
    category,
    description: obs.description,
    condition: tryStructuredCondition(obs.conditionText) ?? {
      kind: 'opaque',
      evidenceIds: [evidenceId],
    },
    featureIds: [],
    evidenceIds: classification === 'observed' ? [evidenceId] : evidenceId ? [evidenceId] : [],
    observationClassification: classification,
    confidence: obs.confidence,
    analysisLimitations: [
      ...obs.limitations,
      'Frontend observation; does not establish backend enforcement.',
    ],
    approvalStatus: 'not-applicable',
  };

  // Unresolved comment claims still keep evidence but classification unresolved
  if (classification === 'unresolved' && rule.evidenceIds.length === 0) {
    // validation requires observed rules to have evidence; unresolved may reference evidence
  }

  const relationships: DocumentationRelationship[] = [
    {
      id: relationshipLogicalId({
        kind: 'rule-supported-by-evidence',
        fromId: ruleId,
        toId: evidenceId,
      }),
      kind: 'rule-supported-by-evidence',
      fromId: ruleId,
      toId: evidenceId,
      origin: classification === 'observed' ? 'source-backed' : 'unresolved',
      confidence: obs.confidence,
    },
  ];

  return { rules: [rule], evidence: [evidence], relationships };
}

export function normalizeBackendObservation(
  obs: BackendRawObservation,
  sourceSnapshotId: string,
): NormalizedRuleBundle {
  const joinedEvidence = obs.evidenceLines.join('\n');
  const redacted = redactSourceText(joinedEvidence);
  const contentHash = sha256(redacted);
  const evidenceId = evidenceLogicalId({
    kind: 'file-span',
    sourceSnapshotId,
    file: obs.file,
    symbolName: obs.ownerSymbol,
    contentHash,
    graphNodeId: obs.graphNodeId,
  });

  const evidence: EvidenceReference = {
    id: evidenceId,
    kind: 'file-span',
    directness: obs.classification === 'observed' ? 'direct' : 'indirect',
    confidence: obs.confidence,
    freshness: 'current',
    file: obs.file,
    symbolName: obs.ownerSymbol,
    graphNodeId: obs.graphNodeId,
    span: {
      startLine: obs.startLine,
      startColumn: obs.startColumn,
      endLine: obs.endLine,
      endColumn: obs.endColumn,
    },
    contentHash,
    sourceFileHash: obs.sourceFileHash,
    sourceSnapshotId,
    untrustedSourceData: true,
    redactedExcerpt: redacted.slice(0, 400),
    redacted: redacted !== joinedEvidence,
    note: obs.declaredOnly
      ? 'Declared constraint; enforcement wiring not confirmed'
      : undefined,
  };

  const structured = tryStructuredCondition(obs.conditionText);
  // Site-distinguish identical conditions observed in different files/handlers so
  // dedupe cannot collapse Create vs Publish (or sibling endpoints) into one rule.
  // conditionFingerprint prefers structured and ignores description — bake site salt
  // into fingerprint-only structured raw while preserving semantic condition on the rule.
  const siteKey = `${obs.source}:${obs.file}:${obs.ownerSymbol ?? ''}:${obs.conditionText}`;
  const fp = conditionFingerprint({
    structured: { kind: 'custom', raw: siteKey },
    description: siteKey,
  });
  const ruleId = businessRuleLogicalId({
    category: obs.category,
    featureIds: [],
    conditionFingerprint: fp,
    evidenceContentHashes: [contentHash],
  });

  const rule: BusinessRuleRecord = {
    id: ruleId,
    revision: 1,
    category: obs.category,
    description: obs.description,
    condition: structured ?? { kind: 'opaque', evidenceIds: [evidenceId] },
    observedOutcome: obs.outcome,
    rejectionOutcome: obs.rejectionOutcome,
    actor: obs.actor,
    featureIds: [],
    evidenceIds: [evidenceId],
    observationClassification: obs.classification,
    confidence: obs.confidence,
    analysisLimitations: [
      ...obs.limitations,
      ...(obs.declaredOnly
        ? ['Declared validation/auth metadata without confirmed enforcement wiring.']
        : []),
      ...(!obs.graphNodeId
        ? [
            'Source-backed rule evidence has no canonical graph membership; associations may remain source-backed without inventing graph nodes.',
          ]
        : []),
    ],
    approvalStatus: 'not-applicable',
  };

  return {
    rules: [rule],
    evidence: [evidence],
    relationships: [
      {
        id: relationshipLogicalId({
          kind: 'rule-supported-by-evidence',
          fromId: ruleId,
          toId: evidenceId,
        }),
        kind: 'rule-supported-by-evidence',
        fromId: ruleId,
        toId: evidenceId,
        origin: obs.classification === 'observed' ? 'source-backed' : 'inferred',
        confidence: obs.confidence,
      },
    ],
  };
}

/** Deduplicate by logical rule id; prefer higher-confidence / observed. */
export function dedupeRuleBundles(bundles: readonly NormalizedRuleBundle[]): NormalizedRuleBundle {
  const rulesById = new Map<string, BusinessRuleRecord>();
  const evidenceById = new Map<string, EvidenceReference>();
  const relById = new Map<string, DocumentationRelationship>();

  const rank = (r: BusinessRuleRecord): number => {
    const c = r.observationClassification === 'observed' ? 3 : r.observationClassification === 'inferred' ? 2 : 1;
    const conf = r.confidence === 'high' ? 3 : r.confidence === 'medium' ? 2 : 1;
    return c * 10 + conf;
  };

  for (const bundle of bundles) {
    for (const ev of bundle.evidence) evidenceById.set(ev.id, ev);
    for (const rel of bundle.relationships) relById.set(rel.id, rel);
    for (const rule of bundle.rules) {
      const prev = rulesById.get(rule.id);
      if (!prev || rank(rule) > rank(prev)) rulesById.set(rule.id, rule);
    }
  }

  return {
    rules: [...rulesById.values()].sort((a, b) => a.id.localeCompare(b.id)),
    evidence: [...evidenceById.values()].sort((a, b) => a.id.localeCompare(b.id)),
    relationships: [...relById.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
}
