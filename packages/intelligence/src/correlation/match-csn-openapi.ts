import type { CsnDefinition, CsnImportSnapshot, CsnOperation } from '../csn/types.js';
import type { ProviderDiagnostic } from '../types.js';
import { correlationRecordId, localName, normalizeOperationPath } from './identity.js';
import type {
  CorrelationLimits,
  CorrelationRecord,
  OpenApiOperationRef,
} from './types.js';

/**
 * CSN ↔ OpenAPI correlation.
 * Explicit hooks / operationId matches → exact.
 * Path/method heuristics → inferred (never prove HTTP endpoint existence).
 * Short-name-only matches are never exact.
 */
export function matchCsnOpenApi(
  projectId: string,
  csn: CsnImportSnapshot,
  operations: readonly OpenApiOperationRef[],
  limits: CorrelationLimits,
): { readonly records: CorrelationRecord[]; readonly diagnostics: ProviderDiagnostic[] } {
  const records: CorrelationRecord[] = [];
  const diagnostics: ProviderDiagnostic[] = [];
  const ops = operations.slice(0, limits.maxOpenApiOperations);
  if (operations.length > limits.maxOpenApiOperations) {
    diagnostics.push({
      code: 'correlation-openapi-truncated',
      severity: 'warning',
      message: `OpenAPI operations truncated to ${limits.maxOpenApiOperations}`,
      stage: 'correlate',
    });
  }

  const hookHints = new Set(csn.correlationHooks.openApiOperationHints.map((h) => h.toLowerCase()));
  const byOperationId = new Map<string, OpenApiOperationRef[]>();
  for (const op of ops) {
    if (!op.operationId) continue;
    const key = op.operationId.toLowerCase();
    const list = byOperationId.get(key) ?? [];
    list.push(op);
    byOperationId.set(key, list);
  }

  const csnOps: Array<{ def: CsnDefinition; op: CsnOperation }> = [];
  for (const def of csn.definitions) {
    for (const op of def.operations) {
      csnOps.push({ def, op });
    }
  }

  for (const { def, op } of csnOps) {
    if (records.length >= limits.maxCorrelations) break;
    const hintKey = `${def.qualifiedName}.${op.name}`.toLowerCase();
    const shortHint = `${localName(def.qualifiedName)}.${op.name}`.toLowerCase();
    const explicitHits: OpenApiOperationRef[] = [];

    // Explicit hook: full qualified hint in CSN hooks matching operationId or id
    for (const api of ops) {
      const oid = api.operationId?.toLowerCase();
      if (oid && (oid === op.name.toLowerCase() || oid === shortHint || hookHints.has(`${def.qualifiedName}.${op.name}`.toLowerCase()) && oid === op.name.toLowerCase())) {
        // operationId exact match on action/function name only is weak if duplicated — collect
        if (oid === op.name.toLowerCase() || oid === shortHint) {
          explicitHits.push(api);
        }
      }
      if (api.id.toLowerCase().includes(op.name.toLowerCase()) && hookHints.has(hintKey)) {
        if (!explicitHits.includes(api)) explicitHits.push(api);
      }
    }

    // Stronger: operationId equals CSN operation name uniquely among ops
    const byName = byOperationId.get(op.name.toLowerCase()) ?? [];
    if (byName.length === 1 && explicitHits.length === 0) {
      // Unique operationId == op name → exact via qualified-identity when service also aligns
      const api = byName[0]!;
      const serviceLocal = localName(def.qualifiedName).toLowerCase();
      if (
        api.path.toLowerCase().includes(serviceLocal) ||
        hookHints.has(hintKey) ||
        def.kind === 'service'
      ) {
        records.push(
          build({
            projectId,
            csn,
            sourceId: op.id,
            target: api,
            resolution: 'exact',
            matchMechanism: 'qualified-identity',
            reason: 'unique-operationId-matches-csn-operation',
            confidence: 'high',
            claimClass: 'imported-tool-claim',
          }),
        );
        continue;
      }
    }

    if (explicitHits.length === 1) {
      records.push(
        build({
          projectId,
          csn,
          sourceId: op.id,
          target: explicitHits[0]!,
          resolution: 'exact',
          matchMechanism: 'explicit-hook',
          reason: 'explicit-openapi-hook-or-operationId',
          confidence: 'high',
          claimClass: 'imported-tool-claim',
        }),
      );
      continue;
    }
    if (explicitHits.length > 1) {
      records.push(
        buildAmbiguous({
          projectId,
          csn,
          sourceId: op.id,
          candidates: explicitHits.slice(0, limits.maxCandidatesPerSource),
          matchMechanism: 'explicit-hook',
          reason: 'multiple-openapi-operations-match-hook',
        }),
      );
      continue;
    }

    // Heuristic path: /Service/Entity or /service/action
    const heuristicHits = ops.filter((api) => {
      const p = normalizeOperationPath(api.path);
      const svc = localName(def.kind === 'service' ? def.qualifiedName : def.namespace ?? def.qualifiedName).toLowerCase();
      const entity = localName(def.qualifiedName).toLowerCase();
      const action = op.name.toLowerCase();
      return (
        (p.includes(`/${svc.toLowerCase()}`) && p.includes(`/${action}`)) ||
        (p.includes(`/${entity}`) && p.includes(`/${action}`)) ||
        p.endsWith(`/${action}`)
      );
    });

    // Path ending with action alone is weak if many ops share suffix — treat multi as ambiguous
    if (heuristicHits.length === 1) {
      records.push(
        build({
          projectId,
          csn,
          sourceId: op.id,
          target: heuristicHits[0]!,
          resolution: 'inferred',
          matchMechanism: 'path-method-heuristic',
          reason: 'heuristic-path-similarity-not-runtime-proof',
          confidence: 'low',
          claimClass: 'inferred',
        }),
      );
      continue;
    }
    if (heuristicHits.length > 1) {
      records.push(
        buildAmbiguous({
          projectId,
          csn,
          sourceId: op.id,
          candidates: heuristicHits.slice(0, limits.maxCandidatesPerSource),
          matchMechanism: 'path-method-heuristic',
          reason: 'multiple-heuristic-openapi-path-matches',
        }),
      );
      continue;
    }

    // Short-name-only collision check: never exact
    const shortNameHits = ops.filter((api) => api.operationId?.toLowerCase() === op.name.toLowerCase());
    if (shortNameHits.length > 1) {
      records.push(
        buildAmbiguous({
          projectId,
          csn,
          sourceId: op.id,
          candidates: shortNameHits.slice(0, limits.maxCandidatesPerSource),
          matchMechanism: 'name-hint',
          reason: 'duplicate-short-name-operationId-not-exact',
        }),
      );
      continue;
    }

    records.push(
      buildUnresolved({
        projectId,
        csn,
        sourceId: op.id,
        reason: 'no-openapi-operation-match',
      }),
    );
  }

  records.sort((a, b) => a.id.localeCompare(b.id));
  return { records, diagnostics };
}

function build(input: {
  projectId: string;
  csn: CsnImportSnapshot;
  sourceId: string;
  target: OpenApiOperationRef;
  resolution: CorrelationRecord['resolution'];
  matchMechanism: CorrelationRecord['matchMechanism'];
  reason: string;
  confidence: CorrelationRecord['confidence'];
  claimClass: CorrelationRecord['claimClass'];
}): CorrelationRecord {
  const id = correlationRecordId({
    projectId: input.projectId,
    relationshipType: 'csn-openapi-operation',
    sourceEvidenceId: input.sourceId,
    targetEvidenceId: input.target.id,
    resolution: input.resolution,
    matchMechanism: input.matchMechanism,
  });
  return {
    id,
    projectId: input.projectId,
    relationshipType: 'csn-openapi-operation',
    resolution: input.resolution,
    matchMechanism: input.matchMechanism,
    sourceProviderId: 'sap-csn',
    sourceEvidenceId: input.sourceId,
    targetProviderId: 'openapi',
    targetEvidenceId: input.target.id,
    supportingEvidenceIds: input.csn.evidence.map((e) => e.id).slice(0, 4),
    reason: input.reason,
    confidence: input.confidence,
    claimClass: input.claimClass,
    sourceSnapshotId: input.csn.sourceSnapshotId,
    freshness: input.csn.freshness,
    evidence: [],
  };
}

function buildAmbiguous(input: {
  projectId: string;
  csn: CsnImportSnapshot;
  sourceId: string;
  candidates: readonly OpenApiOperationRef[];
  matchMechanism: CorrelationRecord['matchMechanism'];
  reason: string;
}): CorrelationRecord {
  const ids = input.candidates.map((c) => c.id).sort();
  const id = correlationRecordId({
    projectId: input.projectId,
    relationshipType: 'csn-openapi-operation',
    sourceEvidenceId: input.sourceId,
    targetEvidenceId: ids.join('|'),
    resolution: 'ambiguous',
    matchMechanism: input.matchMechanism,
  });
  return {
    id,
    projectId: input.projectId,
    relationshipType: 'csn-openapi-operation',
    resolution: 'ambiguous',
    matchMechanism: input.matchMechanism,
    sourceProviderId: 'sap-csn',
    sourceEvidenceId: input.sourceId,
    targetProviderId: 'openapi',
    targetEvidenceId: ids[0] ?? 'openapi:ambiguous',
    supportingEvidenceIds: [],
    reason: input.reason,
    confidence: 'none',
    claimClass: 'inferred',
    sourceSnapshotId: input.csn.sourceSnapshotId,
    freshness: input.csn.freshness,
    candidateTargetIds: ids,
    evidence: [],
  };
}

function buildUnresolved(input: {
  projectId: string;
  csn: CsnImportSnapshot;
  sourceId: string;
  reason: string;
}): CorrelationRecord {
  const id = correlationRecordId({
    projectId: input.projectId,
    relationshipType: 'csn-openapi-operation',
    sourceEvidenceId: input.sourceId,
    targetEvidenceId: 'openapi:none',
    resolution: 'unresolved',
    matchMechanism: 'qualified-identity',
  });
  return {
    id,
    projectId: input.projectId,
    relationshipType: 'csn-openapi-operation',
    resolution: 'unresolved',
    matchMechanism: 'qualified-identity',
    sourceProviderId: 'sap-csn',
    sourceEvidenceId: input.sourceId,
    targetProviderId: 'openapi',
    targetEvidenceId: 'openapi:none',
    supportingEvidenceIds: [],
    reason: input.reason,
    confidence: 'none',
    claimClass: 'inferred',
    sourceSnapshotId: input.csn.sourceSnapshotId,
    freshness: input.csn.freshness,
    evidence: [],
  };
}
