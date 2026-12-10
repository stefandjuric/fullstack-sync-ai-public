import type { CsnDefinition, CsnImportSnapshot, CsnOperation } from '../csn/types.js';
import type { ODataDefinition, ODataImportSnapshot, ODataOperation } from '../odata/types.js';
import type { ProviderDiagnostic } from '../types.js';
import { correlationRecordId, localName } from './identity.js';
import type { CorrelationLimits, CorrelationRecord } from './types.js';

/** CAP convention: CSN `ns.Service.Entity` ↔ OData `Service.Entity`. */
function capServiceQualifiedMatch(csnQualified: string, odataQualified: string): boolean {
  const csn = csnQualified.toLowerCase();
  const odata = odataQualified.toLowerCase();
  if (csn === odata) return true;
  const oParts = odata.split('.');
  const cParts = csn.split('.');
  if (oParts.length >= 2 && cParts.length >= oParts.length) {
    return cParts.slice(-oParts.length).join('.') === odata;
  }
  return false;
}

function artifactProvenanceSuffix(odata: ODataImportSnapshot): string {
  const fromDef = odata.definitions.find((d) => d.artifactId)?.artifactId;
  if (fromDef) return `#${fromDef}`;
  const pathHint = odata.artifactHashes[0]?.path;
  if (pathHint) return `#path:${pathHint}`;
  return '';
}

function withArtifactProvenance(targetId: string, odata: ODataImportSnapshot): string {
  const suffix = artifactProvenanceSuffix(odata);
  if (!suffix || targetId.includes(suffix)) return targetId;
  return `${targetId}${suffix}`;
}

function build(input: {
  readonly projectId: string;
  readonly csn: CsnImportSnapshot;
  readonly odata: ODataImportSnapshot;
  readonly sourceId: string;
  readonly targetId: string;
  readonly relationshipType:
    | 'csn-odata-entity-set'
    | 'csn-odata-entity-type'
    | 'csn-odata-operation'
    | 'csn-odata-navigation';
  readonly resolution: CorrelationRecord['resolution'];
  readonly matchMechanism: CorrelationRecord['matchMechanism'];
  readonly reason: string;
  readonly confidence: CorrelationRecord['confidence'];
  readonly candidateTargetIds?: readonly string[];
}): CorrelationRecord {
  const freshness =
    input.csn.freshness === 'stale' || input.odata.freshness === 'stale' ? 'stale' : 'current';
  const targetEvidenceId = withArtifactProvenance(input.targetId, input.odata);
  const candidateTargetIds = input.candidateTargetIds?.map((id) =>
    withArtifactProvenance(id, input.odata),
  );
  return {
    id: correlationRecordId({
      projectId: input.projectId,
      relationshipType: input.relationshipType,
      sourceEvidenceId: input.sourceId,
      targetEvidenceId,
      resolution: input.resolution,
      matchMechanism: input.matchMechanism,
    }),
    projectId: input.projectId,
    relationshipType: input.relationshipType,
    resolution: input.resolution,
    matchMechanism: input.matchMechanism,
    sourceProviderId: 'sap-csn',
    sourceEvidenceId: input.sourceId,
    targetProviderId: 'sap-odata',
    targetEvidenceId,
    supportingEvidenceIds: [],
    reason: input.reason,
    confidence: input.confidence,
    claimClass: input.resolution === 'exact' ? 'imported-tool-claim' : 'inferred',
    sourceSnapshotId: input.csn.sourceSnapshotId,
    targetSnapshotId: input.odata.sourceSnapshotId,
    freshness,
    candidateTargetIds,
    evidence: [],
  };
}

/**
 * CSN ↔ OData correlation.
 * Exact requires explicit hooks or unique fully-qualified identity evidence.
 * Unique short-name alone is never exact.
 */
export function matchCsnOData(
  projectId: string,
  csn: CsnImportSnapshot,
  odata: ODataImportSnapshot,
  limits: CorrelationLimits,
): { readonly records: CorrelationRecord[]; readonly diagnostics: ProviderDiagnostic[] } {
  const records: CorrelationRecord[] = [];
  const diagnostics: ProviderDiagnostic[] = [];

  const hookKeys = new Set(
    csn.correlationHooks.odataEntitySetKeys.map((k) => k.toLowerCase()),
  );

  const entitySets = odata.definitions.filter((d) => d.kind === 'entity-set');
  const entityTypes = odata.definitions.filter((d) => d.kind === 'entity-type');
  const odataOps = odata.definitions.filter((d) => d.kind === 'action' || d.kind === 'function');

  const csnEntities = csn.definitions.filter(
    (d) => d.kind === 'entity' || d.kind === 'projection' || d.kind === 'service',
  );

  // Entity set / entity type correlations
  for (const csnDef of csnEntities) {
    if (records.length >= limits.maxCorrelations) break;
    const q = csnDef.qualifiedName.toLowerCase();
    const short = localName(csnDef.qualifiedName).toLowerCase();

    const uniqueQualifiedSets = entitySets.filter((es) => {
      const et = es.entityType ?? '';
      return et.toLowerCase() === q || capServiceQualifiedMatch(csnDef.qualifiedName, et);
    });

    if (uniqueQualifiedSets.length === 1) {
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: csnDef.id,
          targetId: uniqueQualifiedSets[0]!.id,
          relationshipType: 'csn-odata-entity-set',
          resolution: 'exact',
          matchMechanism: 'qualified-identity',
          reason: 'csn-qualified-name-matches-odata-entity-type-on-unique-entity-set',
          confidence: 'high',
        }),
      );
    } else if (uniqueQualifiedSets.length > 1) {
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: csnDef.id,
          targetId: uniqueQualifiedSets[0]!.id,
          relationshipType: 'csn-odata-entity-set',
          resolution: 'ambiguous',
          matchMechanism: 'qualified-identity',
          reason: 'multiple-entity-sets-expose-same-qualified-entity-type',
          confidence: 'medium',
          candidateTargetIds: uniqueQualifiedSets.map((s) => s.id),
        }),
      );
    } else {
      const shortHits = entitySets.filter((es) => es.name.toLowerCase() === short);
      if (shortHits.length === 1 && hookKeys.has(q)) {
        // Hook + unique short name still inferred unless entityType also qualifies
        const hit = shortHits[0]!;
        if ((hit.entityType ?? '').toLowerCase() === q) {
          records.push(
            build({
              projectId,
              csn,
              odata,
              sourceId: csnDef.id,
              targetId: hit.id,
              relationshipType: 'csn-odata-entity-set',
              resolution: 'exact',
              matchMechanism: 'explicit-hook',
              reason: 'odataEntitySetKeys-hook-and-qualified-entity-type',
              confidence: 'high',
            }),
          );
        } else {
          records.push(
            build({
              projectId,
              csn,
              odata,
              sourceId: csnDef.id,
              targetId: hit.id,
              relationshipType: 'csn-odata-entity-set',
              resolution: 'inferred',
              matchMechanism: 'name-hint',
              reason: 'hook-plus-unique-short-name-without-qualified-entity-type',
              confidence: 'low',
            }),
          );
        }
      } else if (shortHits.length === 1) {
        records.push(
          build({
            projectId,
            csn,
            odata,
            sourceId: csnDef.id,
            targetId: shortHits[0]!.id,
            relationshipType: 'csn-odata-entity-set',
            resolution: 'inferred',
            matchMechanism: 'name-hint',
            reason: 'unique-short-name-only-never-exact',
            confidence: 'low',
          }),
        );
      } else if (shortHits.length > 1) {
        records.push(
          build({
            projectId,
            csn,
            odata,
            sourceId: csnDef.id,
            targetId: shortHits[0]!.id,
            relationshipType: 'csn-odata-entity-set',
            resolution: 'ambiguous',
            matchMechanism: 'name-hint',
            reason: 'duplicate-short-name-entity-sets',
            confidence: 'low',
            candidateTargetIds: shortHits.map((s) => s.id),
          }),
        );
      } else if (csnDef.kind === 'entity' || csnDef.kind === 'projection') {
        records.push(
          build({
            projectId,
            csn,
            odata,
            sourceId: csnDef.id,
            targetId: 'odata:unresolved',
            relationshipType: 'csn-odata-entity-set',
            resolution: 'unresolved',
            matchMechanism: 'name-hint',
            reason: 'no-matching-odata-entity-set',
            confidence: 'none',
          }),
        );
      }
    }

    // Entity type correlation
    const typeHits = entityTypes.filter(
      (t) =>
        t.qualifiedName.toLowerCase() === q ||
        capServiceQualifiedMatch(csnDef.qualifiedName, t.qualifiedName),
    );
    if (typeHits.length === 1 && records.length < limits.maxCorrelations) {
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: csnDef.id,
          targetId: typeHits[0]!.id,
          relationshipType: 'csn-odata-entity-type',
          resolution: 'exact',
          matchMechanism: 'qualified-identity',
          reason: 'csn-qualified-name-matches-odata-entity-type',
          confidence: 'high',
        }),
      );
    } else if (typeHits.length > 1 && records.length < limits.maxCorrelations) {
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: csnDef.id,
          targetId: typeHits[0]!.id,
          relationshipType: 'csn-odata-entity-type',
          resolution: 'ambiguous',
          matchMechanism: 'qualified-identity',
          reason: 'multiple-odata-entity-types-match-csn-qualified-identity',
          confidence: 'medium',
          candidateTargetIds: typeHits.map((t) => t.id),
        }),
      );
    } else if (typeHits.length === 0) {
      const shortTypes = entityTypes.filter((t) => t.name.toLowerCase() === short);
      if (shortTypes.length === 1 && records.length < limits.maxCorrelations) {
        records.push(
          build({
            projectId,
            csn,
            odata,
            sourceId: csnDef.id,
            targetId: shortTypes[0]!.id,
            relationshipType: 'csn-odata-entity-type',
            resolution: 'inferred',
            matchMechanism: 'name-hint',
            reason: 'unique-short-name-entity-type-only',
            confidence: 'low',
          }),
        );
      } else if (shortTypes.length > 1 && records.length < limits.maxCorrelations) {
        records.push(
          build({
            projectId,
            csn,
            odata,
            sourceId: csnDef.id,
            targetId: shortTypes[0]!.id,
            relationshipType: 'csn-odata-entity-type',
            resolution: 'ambiguous',
            matchMechanism: 'name-hint',
            reason: 'duplicate-short-name-entity-types',
            confidence: 'low',
            candidateTargetIds: shortTypes.map((t) => t.id),
          }),
        );
      }
    }

  }

  // Operations
  const csnOps: Array<{ def: CsnDefinition; op: CsnOperation }> = [];
  for (const def of csn.definitions) {
    for (const op of def.operations) csnOps.push({ def, op });
  }

  for (const { def, op } of csnOps) {
    if (records.length >= limits.maxCorrelations) break;
    const qOp = `${def.qualifiedName}.${op.name}`.toLowerCase();
    const shortOp = op.name.toLowerCase();

    const exactOps = odataOps.filter((d) => {
      const o: ODataOperation | undefined = d.operations[0];
      if (!o) return false;
      return (
        o.qualifiedName.toLowerCase() === qOp ||
        `${d.namespace}.${o.name}`.toLowerCase() === qOp ||
        capServiceQualifiedMatch(`${def.qualifiedName}.${op.name}`, o.qualifiedName) ||
        capServiceQualifiedMatch(`${def.qualifiedName}.${op.name}`, `${d.namespace}.${o.name}`)
      );
    });

    if (exactOps.length === 1) {
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: op.id,
          targetId: exactOps[0]!.id,
          relationshipType: 'csn-odata-operation',
          resolution: 'exact',
          matchMechanism: 'qualified-identity',
          reason: 'csn-operation-qualified-name-matches-odata-operation',
          confidence: 'high',
        }),
      );
      continue;
    }

    const byShort = odataOps.filter((d) => d.name.toLowerCase() === shortOp);
    if (byShort.length === 1) {
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: op.id,
          targetId: byShort[0]!.id,
          relationshipType: 'csn-odata-operation',
          resolution: 'inferred',
          matchMechanism: 'name-hint',
          reason: 'unique-short-name-operation-only',
          confidence: 'low',
        }),
      );
    } else if (byShort.length > 1) {
      // Overloads or duplicate short names → ambiguous (never exact on short name)
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: op.id,
          targetId: byShort[0]!.id,
          relationshipType: 'csn-odata-operation',
          resolution: 'ambiguous',
          matchMechanism: 'name-hint',
          reason: 'overloaded-or-duplicate-operation-short-names',
          confidence: 'low',
          candidateTargetIds: byShort.map((d) => d.id),
        }),
      );
    } else {
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: op.id,
          targetId: 'odata:unresolved',
          relationshipType: 'csn-odata-operation',
          resolution: 'unresolved',
          matchMechanism: 'name-hint',
          reason: 'no-matching-odata-operation',
          confidence: 'none',
        }),
      );
    }
  }

  // Navigation: CSN associations ↔ OData navigation properties (inferred unless qualified target matches)
  for (const rel of csn.relationships) {
    if (records.length >= limits.maxCorrelations) break;
    if (rel.type !== 'associates' && rel.type !== 'composes') continue;
    const element = (rel.elementName ?? localName(rel.from)).toLowerCase();
    const toQ = rel.to.toLowerCase();
    const fromEntity = entityTypes.find(
      (et) =>
        et.qualifiedName.toLowerCase() === rel.from.toLowerCase() ||
        et.name.toLowerCase() === localName(rel.from).toLowerCase(),
    );
    const scoped = (fromEntity ? [fromEntity] : entityTypes).flatMap((et) =>
      et.navigationProperties
        .filter((n) => n.name.toLowerCase() === element || n.type.toLowerCase() === toQ)
        .map((n) => ({ et, n })),
    );
    const typed = (fromEntity ? [fromEntity] : entityTypes).flatMap((et) =>
      et.navigationProperties
        .filter((n) => n.type.toLowerCase() === toQ)
        .map((n) => ({ et, n })),
    );
    if (typed.length === 1) {
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: rel.id,
          targetId: typed[0]!.n.id,
          relationshipType: 'csn-odata-navigation',
          resolution: 'exact',
          matchMechanism: 'qualified-identity',
          reason: 'csn-association-target-matches-odata-navigation-type',
          confidence: 'high',
        }),
      );
    } else if (typed.length > 1) {
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: rel.id,
          targetId: typed[0]!.n.id,
          relationshipType: 'csn-odata-navigation',
          resolution: 'ambiguous',
          matchMechanism: 'qualified-identity',
          reason: 'multiple-navigation-properties-share-target-type',
          confidence: 'medium',
          candidateTargetIds: typed.map((t) => t.n.id),
        }),
      );
    } else if (scoped.length === 1) {
      records.push(
        build({
          projectId,
          csn,
          odata,
          sourceId: rel.id,
          targetId: scoped[0]!.n.id,
          relationshipType: 'csn-odata-navigation',
          resolution: 'inferred',
          matchMechanism: 'name-hint',
          reason: 'navigation-name-hint-only',
          confidence: 'low',
        }),
      );
    }
  }

  return { records, diagnostics };
}

export type { ODataDefinition };
