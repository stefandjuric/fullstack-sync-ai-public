import type { DocumentationSnapshot } from '../types.js';
import type { IncrementalEquivalenceReport } from './types.js';

/**
 * Compare canonical semantic documentation content.
 * Excludes volatile execution metadata and revision counters by design.
 */
export function compareDocumentationSemanticEquivalence(
  incremental: DocumentationSnapshot,
  fullRegeneration: DocumentationSnapshot,
): IncrementalEquivalenceReport {
  const mismatches: string[] = [];

  if (incremental.identity.projectId !== fullRegeneration.identity.projectId) {
    mismatches.push(
      `projectId: ${incremental.identity.projectId} vs ${fullRegeneration.identity.projectId}`,
    );
  }
  if (incremental.schemaVersion !== fullRegeneration.schemaVersion) {
    mismatches.push(
      `schemaVersion: ${incremental.schemaVersion} vs ${fullRegeneration.schemaVersion}`,
    );
  }

  compareIds(
    'features',
    incremental.features.map((f) => f.id),
    fullRegeneration.features.map((f) => f.id),
    mismatches,
  );
  compareIds(
    'businessRules',
    incremental.businessRules.map((r) => r.id),
    fullRegeneration.businessRules.map((r) => r.id),
    mismatches,
  );
  compareIds(
    'evidence',
    incremental.evidence.map((e) => e.id),
    fullRegeneration.evidence.map((e) => e.id),
    mismatches,
  );
  compareIds(
    'tests',
    incremental.tests.map((t) => t.id),
    fullRegeneration.tests.map((t) => t.id),
    mismatches,
  );
  compareIds(
    'relationships',
    incremental.relationships.map((r) => r.id),
    fullRegeneration.relationships.map((r) => r.id),
    mismatches,
  );

  // Approved requirements: statement/criteria/status/revision must match
  const incReq = canonicalRequirements(incremental);
  const fullReq = canonicalRequirements(fullRegeneration);
  if (incReq !== fullReq) {
    mismatches.push('approved requirements semantic mismatch');
  }

  // Feature boundaries (name + api ops + rule sets)
  const incFeat = canonicalFeatures(incremental);
  const fullFeat = canonicalFeatures(fullRegeneration);
  if (incFeat !== fullFeat) {
    mismatches.push('feature identities/boundaries semantic mismatch');
  }

  const incRules = canonicalRules(incremental);
  const fullRules = canonicalRules(fullRegeneration);
  if (incRules !== fullRules) {
    mismatches.push('observed rules / classifications / conditions semantic mismatch');
  }

  return {
    compared: true,
    equivalent: mismatches.length === 0,
    mismatches,
    note:
      'Compared canonical semantic state; excluded documentationRevision, createdAt, and execution timings.',
  };
}

function compareIds(
  label: string,
  a: readonly string[],
  b: readonly string[],
  mismatches: string[],
): void {
  const sa = [...a].sort();
  const sb = [...b].sort();
  if (sa.length !== sb.length || sa.some((v, i) => v !== sb[i])) {
    mismatches.push(`${label} id set mismatch (${sa.length} vs ${sb.length})`);
  }
}

function canonicalRequirements(s: DocumentationSnapshot): string {
  return JSON.stringify(
    [...s.requirements]
      .map((r) => ({
        id: r.id,
        revision: r.revision,
        status: r.status,
        statement: r.statement,
        acceptanceCriteria: r.acceptanceCriteria,
        approval: r.approval,
      }))
      .sort((a, b) => a.id.localeCompare(b.id) || a.revision - b.revision),
  );
}

function canonicalFeatures(s: DocumentationSnapshot): string {
  return JSON.stringify(
    [...s.features]
      .map((f) => ({
        id: f.id,
        name: f.name,
        candidateStatus: f.candidateStatus,
        featureKind: f.featureKind,
        apiOperations: [...(f.apiOperations ?? [])].sort(),
        businessRuleIds: [...f.businessRuleIds].sort(),
        sharedDependencyRefs: [...(f.sharedDependencyRefs ?? [])].sort(),
        exclusions: [...(f.exclusions ?? [])].sort(),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
}

function canonicalRules(s: DocumentationSnapshot): string {
  return JSON.stringify(
    [...s.businessRules]
      .map((r) => ({
        id: r.id,
        category: r.category,
        description: r.description,
        condition: r.condition,
        observedOutcome: r.observedOutcome,
        rejectionOutcome: r.rejectionOutcome,
        observationClassification: r.observationClassification,
        relevance: r.relevance,
        featureIds: [...r.featureIds].sort(),
        evidenceIds: [...r.evidenceIds].sort(),
        approvalStatus: r.approvalStatus,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
}
