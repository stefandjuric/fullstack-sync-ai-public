import { createHash } from 'node:crypto';
import type { CorrelationOutcome, ExternalEvidenceProjection, TrustClass } from './types.js';
import { CLAIM_CLASS } from './types.js';
import { detectPromptInjection } from './validate.js';

export function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function hashValue(value: unknown): string {
  return fingerprint(value);
}

function excerpt(text: string, max = 240): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  return cleaned.length <= max ? cleaned : `${cleaned.slice(0, max - 1)}…`;
}

export function projectCapDocResult(input: {
  providerId: string;
  providerVersion: string;
  projectId: string;
  acquisitionTimestamp: string;
  result: {
    id: string;
    title: string;
    url?: string;
    excerpt: string;
    score?: number;
  };
  correlation?: CorrelationOutcome;
  correlatedTargetId?: string;
  trust?: TrustClass;
}): ExternalEvidenceProjection {
  const diagnostics: string[] = [];
  if (detectPromptInjection(input.result.excerpt) || detectPromptInjection(input.result.title)) {
    diagnostics.push('PROMPT_INJECTION_MARKERS');
  }
  if (input.result.url) {
    diagnostics.push('EXTERNAL_DOC_URI_PRESENT');
  }
  const redactedExcerpt = excerpt(`${input.result.title}: ${input.result.excerpt}`);
  const projection: ExternalEvidenceProjection = {
    id: `ext:${input.providerId}:search_docs:${input.result.id}`,
    claimClass: CLAIM_CLASS,
    providerId: input.providerId,
    providerVersion: input.providerVersion,
    externalToolName: 'search_docs',
    externalEvidenceId: input.result.id,
    projectId: input.projectId,
    sourceReference: input.result.url,
    artifactFingerprint: fingerprint(input.result),
    acquisitionTimestamp: input.acquisitionTimestamp,
    freshness: 'unknown',
    trustClassification: input.trust ?? 'untrusted-external',
    untrustedSourceData: true,
    redactedExcerpt,
    correlation: input.correlation ?? 'unresolved',
    correlatedTargetId: input.correlatedTargetId,
    diagnostics,
    serializedChars: 0,
  };
  return { ...projection, serializedChars: JSON.stringify(projection).length };
}

export function projectSonarIssue(input: {
  providerId: string;
  providerVersion: string;
  projectId: string;
  acquisitionTimestamp: string;
  issue: {
    key: string;
    rule: string;
    severity: string;
    component: string;
    textRange?: { startLine: number; endLine: number };
    message: string;
    analysisDate?: string;
    projectKey?: string;
  };
  correlation?: CorrelationOutcome;
  correlatedTargetId?: string;
  localProjectKey?: string;
}): ExternalEvidenceProjection {
  const diagnostics: string[] = [];
  if (!input.issue.projectKey) {
    diagnostics.push('MISSING_PROJECT_IDENTITY');
  } else if (input.localProjectKey && input.issue.projectKey !== input.localProjectKey) {
    diagnostics.push('CROSS_PROJECT_EVIDENCE');
  }
  if (input.issue.analysisDate) {
    const analyzed = Date.parse(input.issue.analysisDate);
    if (Number.isFinite(analyzed) && Date.now() - analyzed > 7 * 24 * 60 * 60 * 1000) {
      diagnostics.push('STALE_ANALYSIS');
    }
  } else {
    diagnostics.push('MISSING_ANALYSIS_TIMESTAMP');
  }
  if (detectPromptInjection(input.issue.message)) {
    diagnostics.push('PROMPT_INJECTION_MARKERS');
  }

  const file = input.issue.component.includes(':')
    ? input.issue.component.split(':').slice(1).join(':')
    : input.issue.component;

  const trust: TrustClass = diagnostics.includes('CROSS_PROJECT_EVIDENCE')
    ? 'rejected'
    : 'untrusted-external';

  const projection: ExternalEvidenceProjection = {
    id: `ext:${input.providerId}:list_issues:${input.issue.key}`,
    claimClass: CLAIM_CLASS,
    providerId: input.providerId,
    providerVersion: input.providerVersion,
    externalToolName: 'list_issues',
    externalEvidenceId: input.issue.key,
    projectId: input.projectId,
    file,
    sourceReference: `${input.issue.rule}@${file}`,
    artifactFingerprint: fingerprint(input.issue),
    acquisitionTimestamp: input.acquisitionTimestamp,
    analysisTimestamp: input.issue.analysisDate,
    freshness: diagnostics.includes('STALE_ANALYSIS') ? 'stale' : input.issue.analysisDate ? 'unknown' : 'unknown',
    trustClassification: trust,
    untrustedSourceData: true,
    redactedExcerpt: excerpt(`${input.issue.rule}: ${input.issue.message}`),
    correlation: input.correlation ?? 'unresolved',
    correlatedTargetId: input.correlatedTargetId,
    diagnostics,
    serializedChars: 0,
  };
  return { ...projection, serializedChars: JSON.stringify(projection).length };
}

export function detectDuplicateEvidence(
  a: ExternalEvidenceProjection,
  b: ExternalEvidenceProjection,
): boolean {
  if (a.artifactFingerprint === b.artifactFingerprint) return true;
  if (a.file && b.file && a.file === b.file && a.sourceReference && a.sourceReference === b.sourceReference) {
    return true;
  }
  // Never merge on message text alone.
  return false;
}
