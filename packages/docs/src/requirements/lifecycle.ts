import { assertExplicitRequirementId, featureLogicalId, relationshipLogicalId } from '../identity.js';
import type {
  ApprovedRequirement,
  AssociationReviewStatus,
  DocumentationSnapshot,
  FeatureRecord,
  HumanDefinedFeatureInput,
  RequirementAssociationKind,
  RequirementAssociationOrigin,
  RequirementAssociationRecord,
  RequirementApprovalProvenance,
  RequirementStatus,
} from '../types.js';

const DETERMINISTIC_TIME = '1970-01-01T00:00:00.000Z';

export class RequirementLifecycleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RequirementLifecycleError';
  }
}

export interface RequirementStore {
  readonly requirements: readonly ApprovedRequirement[];
  readonly associations: readonly RequirementAssociationRecord[];
  readonly humanFeatures: readonly FeatureRecord[];
}

export function createEmptyRequirementStore(): RequirementStore {
  return { requirements: [], associations: [], humanFeatures: [] };
}

export function createRequirementDraft(input: {
  readonly id: string;
  readonly statement: string;
  readonly acceptanceCriteria: readonly string[];
  readonly title?: string;
  readonly businessRationale?: string;
  readonly featureIds?: readonly string[];
  readonly actors?: readonly string[];
  readonly preconditions?: readonly string[];
  readonly trigger?: string;
  readonly expectedBehavior?: string;
  readonly rejectedBehavior?: string;
  readonly priority?: ApprovedRequirement['priority'];
  readonly nonMachineComparableCriteriaIndexes?: readonly number[];
  readonly createdAt?: string;
}): ApprovedRequirement {
  const id = assertExplicitRequirementId(input.id);
  if (!input.statement.trim()) {
    throw new RequirementLifecycleError('Draft statement must be non-empty.');
  }
  return {
    id,
    revision: 1,
    statement: input.statement,
    acceptanceCriteria: [...input.acceptanceCriteria],
    status: 'draft',
    featureIds: [...(input.featureIds ?? [])],
    businessRuleIds: [],
    testIds: [],
    createdAt: input.createdAt ?? DETERMINISTIC_TIME,
    updatedAt: input.createdAt ?? DETERMINISTIC_TIME,
    title: input.title,
    businessRationale: input.businessRationale,
    actors: input.actors ? [...input.actors] : undefined,
    preconditions: input.preconditions ? [...input.preconditions] : undefined,
    trigger: input.trigger,
    expectedBehavior: input.expectedBehavior,
    rejectedBehavior: input.rejectedBehavior,
    priority: input.priority,
    nonMachineComparableCriteriaIndexes: input.nonMachineComparableCriteriaIndexes
      ? [...input.nonMachineComparableCriteriaIndexes]
      : undefined,
    revisionHistoryIds: [revisionKey(id, 1)],
  };
}

export function updateRequirementDraft(
  store: RequirementStore,
  id: string,
  patch: Partial<
    Pick<
      ApprovedRequirement,
      | 'statement'
      | 'acceptanceCriteria'
      | 'title'
      | 'businessRationale'
      | 'featureIds'
      | 'actors'
      | 'preconditions'
      | 'trigger'
      | 'expectedBehavior'
      | 'rejectedBehavior'
      | 'priority'
      | 'nonMachineComparableCriteriaIndexes'
      | 'businessRuleIds'
      | 'testIds'
    >
  >,
  updatedAt = DETERMINISTIC_TIME,
): RequirementStore {
  const req = requireById(store, id);
  if (req.status !== 'draft') {
    throw new RequirementLifecycleError(
      `Only draft requirements can be updated in place (got ${req.status}). Create a new revision instead.`,
    );
  }
  const next: ApprovedRequirement = {
    ...req,
    ...patch,
    acceptanceCriteria: patch.acceptanceCriteria
      ? [...patch.acceptanceCriteria]
      : req.acceptanceCriteria,
    featureIds: patch.featureIds ? [...patch.featureIds] : req.featureIds,
    businessRuleIds: patch.businessRuleIds ? [...patch.businessRuleIds] : req.businessRuleIds,
    testIds: patch.testIds ? [...patch.testIds] : req.testIds,
    updatedAt,
  };
  return replaceRequirement(store, next);
}

export function validateRequirementDraft(req: ApprovedRequirement): readonly string[] {
  const issues: string[] = [];
  try {
    assertExplicitRequirementId(req.id);
  } catch (error) {
    issues.push(error instanceof Error ? error.message : String(error));
  }
  if (!req.statement.trim()) issues.push('statement is required');
  if (req.status === 'approved' && !req.approval) {
    issues.push('approved status requires approval provenance');
  }
  if (req.status === 'draft' && req.approval) {
    issues.push('draft must not carry approval provenance');
  }
  for (const idx of req.nonMachineComparableCriteriaIndexes ?? []) {
    if (idx < 0 || idx >= req.acceptanceCriteria.length) {
      issues.push(`nonMachineComparableCriteriaIndexes out of range: ${idx}`);
    }
  }
  return issues;
}

/**
 * Explicit approval. Local metadata only — not cryptographic identity verification.
 * Trust boundary: callers supply approvedBy; the package records it without authn.
 */
export function approveRequirementRevision(
  store: RequirementStore,
  id: string,
  provenance: RequirementApprovalProvenance,
  updatedAt = DETERMINISTIC_TIME,
): RequirementStore {
  const req = requireById(store, id);
  if (req.status !== 'draft' && req.status !== 'deprecated') {
    throw new RequirementLifecycleError(
      `Only draft (or re-opened deprecated) requirements can be approved (got ${req.status}).`,
    );
  }
  if (!provenance.approvedBy.trim()) {
    throw new RequirementLifecycleError('approval.approvedBy is required');
  }
  if (provenance.source !== 'human' && provenance.source !== 'imported-approved-source') {
    throw new RequirementLifecycleError('approval.source must be human or imported-approved-source');
  }
  const issues = validateRequirementDraft({ ...req, status: 'draft', approval: undefined });
  if (issues.length > 0) {
    throw new RequirementLifecycleError(`Cannot approve invalid draft: ${issues.join('; ')}`);
  }
  const next: ApprovedRequirement = {
    ...req,
    status: 'approved',
    approval: { ...provenance },
    updatedAt,
  };
  return replaceRequirement(store, next);
}

/**
 * Approved revisions are immutable. Content changes create a new draft revision
 * that supersedes the previous approved revision after explicit approval of the new one.
 */
export function createRequirementRevision(
  store: RequirementStore,
  id: string,
  patch: Partial<
    Pick<
      ApprovedRequirement,
      | 'statement'
      | 'acceptanceCriteria'
      | 'title'
      | 'businessRationale'
      | 'featureIds'
      | 'expectedBehavior'
      | 'rejectedBehavior'
      | 'priority'
      | 'nonMachineComparableCriteriaIndexes'
    >
  >,
  createdAt = DETERMINISTIC_TIME,
): RequirementStore {
  const prev = requireById(store, id);
  if (prev.status !== 'approved' && prev.status !== 'superseded') {
    throw new RequirementLifecycleError(
      'createRequirementRevision requires an approved (or already superseded) base revision.',
    );
  }
  const nextRevision = prev.revision + 1;
  const draft: ApprovedRequirement = {
    ...prev,
    revision: nextRevision,
    status: 'draft',
    approval: undefined,
    statement: patch.statement ?? prev.statement,
    acceptanceCriteria: patch.acceptanceCriteria
      ? [...patch.acceptanceCriteria]
      : [...prev.acceptanceCriteria],
    title: patch.title ?? prev.title,
    businessRationale: patch.businessRationale ?? prev.businessRationale,
    featureIds: patch.featureIds ? [...patch.featureIds] : [...prev.featureIds],
    expectedBehavior: patch.expectedBehavior ?? prev.expectedBehavior,
    rejectedBehavior: patch.rejectedBehavior ?? prev.rejectedBehavior,
    priority: patch.priority ?? prev.priority,
    nonMachineComparableCriteriaIndexes: patch.nonMachineComparableCriteriaIndexes
      ? [...patch.nonMachineComparableCriteriaIndexes]
      : prev.nonMachineComparableCriteriaIndexes,
    supersedesRequirementId: revisionKey(prev.id, prev.revision),
    supersededByRequirementId: undefined,
    createdAt,
    updatedAt: createdAt,
    revisionHistoryIds: unique([...(prev.revisionHistoryIds ?? []), revisionKey(id, nextRevision)]),
  };

  // Keep previous approved revision immutable in the store as superseded pointer-ready copy
  const frozenPrev: ApprovedRequirement = {
    ...prev,
    supersededByRequirementId: revisionKey(id, nextRevision),
  };

  const without = store.requirements.filter((r) => !(r.id === id && r.revision === prev.revision));
  // Store uses id as logical key for "current" — keep both via revision-qualified companion entries
  // Current API keeps one row per id; history is recorded on revisionHistoryIds + supersession fields.
  // Replace current with draft and append previous as history-only via revisionHistory pattern:
  return {
    ...store,
    requirements: [
      ...without.filter((r) => r.id !== id),
      { ...frozenPrev, status: 'superseded' as RequirementStatus, id: revisionKey(id, prev.revision) },
      draft,
    ],
  };
}

export function supersedeRequirement(
  store: RequirementStore,
  oldId: string,
  newId: string,
  updatedAt = DETERMINISTIC_TIME,
): RequirementStore {
  const older = requireById(store, oldId);
  const newer = requireById(store, newId);
  if (newer.status !== 'approved') {
    throw new RequirementLifecycleError('Successor must be approved before superseding predecessor.');
  }
  const updatedOld: ApprovedRequirement = {
    ...older,
    status: 'superseded',
    supersededByRequirementId: newer.id,
    updatedAt,
  };
  const updatedNew: ApprovedRequirement = {
    ...newer,
    supersedesRequirementId: older.id,
    updatedAt,
  };
  return replaceRequirement(replaceRequirement(store, updatedOld), updatedNew);
}

export function deprecateRequirement(
  store: RequirementStore,
  id: string,
  updatedAt = DETERMINISTIC_TIME,
): RequirementStore {
  const req = requireById(store, id);
  return replaceRequirement(store, { ...req, status: 'deprecated', updatedAt });
}

export function defineHumanFeature(
  store: RequirementStore,
  input: HumanDefinedFeatureInput,
  provenance: { readonly definedBy: string; readonly definedAt?: string; readonly note?: string },
): RequirementStore {
  const id =
    input.id ??
    featureLogicalId({
      name: input.name,
      domain: input.domain,
      module: input.module,
      entryPoints: input.entryPoints,
    });
  const feature: FeatureRecord = {
    id,
    revision: 1,
    name: input.name,
    description: input.description,
    domain: input.domain,
    module: input.module,
    scope: input.scope,
    actors: input.actors,
    entryPoints: input.entryPoints,
    apiOperations: input.apiOperations,
    businessRuleIds: [],
    requirementIds: [],
    testIds: [],
    evidenceIds: [],
    confidence: 'high',
    observationClassification: 'observed',
    candidateStatus: 'human-defined',
    featureKind: 'feature',
    exclusions: input.exclusions,
    linkedCandidateFeatureIds: input.linkedCandidateFeatureIds,
    humanProvenance: {
      definedBy: provenance.definedBy,
      definedAt: provenance.definedAt ?? DETERMINISTIC_TIME,
      note: provenance.note,
    },
  };
  const others = store.humanFeatures.filter((f) => f.id !== id);
  return { ...store, humanFeatures: [...others, feature].sort((a, b) => a.id.localeCompare(b.id)) };
}

export function linkHumanFeatureToCandidate(
  store: RequirementStore,
  humanFeatureId: string,
  candidateFeatureId: string,
  review: {
    readonly reviewStatus: AssociationReviewStatus;
    readonly reviewedBy?: string;
    readonly reviewedAt?: string;
    readonly note?: string;
  },
): RequirementStore {
  const human = store.humanFeatures.find((f) => f.id === humanFeatureId);
  if (!human || human.candidateStatus !== 'human-defined') {
    throw new RequirementLifecycleError(`Unknown human-defined feature: ${humanFeatureId}`);
  }
  const origin: RequirementAssociationOrigin =
    review.reviewStatus === 'accepted'
      ? 'human-approved'
      : review.reviewStatus === 'rejected'
        ? 'rejected'
        : review.reviewStatus === 'proposed'
          ? 'suggested'
          : 'unresolved';
  const assoc = makeAssociation({
    kind: 'human-feature-candidate',
    requirementId: humanFeatureId,
    requirementRevision: human.revision,
    targetId: candidateFeatureId,
    origin,
    reviewStatus: review.reviewStatus,
    reviewedBy: review.reviewedBy,
    reviewedAt: review.reviewedAt,
    note: review.note,
  });
  const linked = unique([...(human.linkedCandidateFeatureIds ?? []), candidateFeatureId]);
  const updatedHuman: FeatureRecord = {
    ...human,
    linkedCandidateFeatureIds: review.reviewStatus === 'rejected' ? human.linkedCandidateFeatureIds : linked,
  };
  return {
    ...store,
    humanFeatures: store.humanFeatures.map((f) => (f.id === humanFeatureId ? updatedHuman : f)),
    associations: upsertAssociation(store.associations, assoc),
  };
}

export function reviewRequirementAssociation(
  store: RequirementStore,
  associationId: string,
  review: {
    readonly reviewStatus: AssociationReviewStatus;
    readonly reviewedBy: string;
    readonly reviewedAt?: string;
    readonly note?: string;
  },
): RequirementStore {
  const existing = store.associations.find((a) => a.id === associationId);
  if (!existing) throw new RequirementLifecycleError(`Unknown association: ${associationId}`);
  const origin: RequirementAssociationOrigin =
    review.reviewStatus === 'accepted'
      ? 'human-approved'
      : review.reviewStatus === 'rejected'
        ? 'rejected'
        : existing.origin;
  const next: RequirementAssociationRecord = {
    ...existing,
    reviewStatus: review.reviewStatus,
    origin,
    reviewedBy: review.reviewedBy,
    reviewedAt: review.reviewedAt ?? DETERMINISTIC_TIME,
    note: review.note ?? existing.note,
    claimsRequirementSatisfaction: false,
  };
  return { ...store, associations: upsertAssociation(store.associations, next) };
}

export function addRequirementAssociation(
  store: RequirementStore,
  input: {
    readonly kind: RequirementAssociationKind;
    readonly requirementId: string;
    readonly targetId: string;
    readonly origin: RequirementAssociationOrigin;
    readonly reviewStatus: AssociationReviewStatus;
    readonly confidence?: RequirementAssociationRecord['confidence'];
    readonly evidenceIds?: readonly string[];
    readonly suggestionReasons?: readonly string[];
    readonly note?: string;
  },
): RequirementStore {
  const req = requireById(store, input.requirementId);
  const assoc = makeAssociation({
    kind: input.kind,
    requirementId: req.id,
    requirementRevision: req.revision,
    targetId: input.targetId,
    origin: input.origin,
    reviewStatus: input.reviewStatus,
    confidence: input.confidence ?? 'medium',
    evidenceIds: input.evidenceIds,
    suggestionReasons: input.suggestionReasons,
    note: input.note,
  });
  return { ...store, associations: upsertAssociation(store.associations, assoc) };
}

/**
 * Merge discovery/observation refresh into a snapshot while preserving human decisions.
 * Rejected associations survive; approved requirement text is never overwritten.
 */
export function mergeDiscoveryPreservingHumanDecisions(
  discoverySnapshot: DocumentationSnapshot,
  store: RequirementStore,
  options?: {
    readonly knownSourceFileHashes?: Readonly<Record<string, string>>;
  },
): {
  readonly snapshot: DocumentationSnapshot;
  readonly store: RequirementStore;
} {
  const humanFeatures = store.humanFeatures;
  const discovered = discoverySnapshot.features.filter((f) => f.candidateStatus !== 'human-defined');
  const features = [
    ...discovered,
    ...humanFeatures.map((hf) => {
      // Do not replace human scope with inferred scope
      return {
        ...hf,
        businessRuleIds: hf.businessRuleIds,
        requirementIds: unique([
          ...hf.requirementIds,
          ...store.requirements.filter((r) => r.featureIds.includes(hf.id)).map((r) => r.id),
        ]),
      };
    }),
  ].sort((a, b) => a.id.localeCompare(b.id));

  const requirements = mergeRequirementRecords(discoverySnapshot.requirements, store.requirements);

  const evidenceById = new Map(discoverySnapshot.evidence.map((e) => [e.id, e]));
  const associations = store.associations.map((a) => {
    if (a.reviewStatus === 'rejected') return a; // survive refresh
    if (!a.evidenceIds || a.evidenceIds.length === 0) return a;
    const stale = a.evidenceIds.some((eid) => {
      const ev = evidenceById.get(eid);
      if (!ev) return true;
      if (ev.freshness === 'stale') return true;
      if (options?.knownSourceFileHashes && ev.file && ev.sourceFileHash) {
        const expected = options.knownSourceFileHashes[ev.file];
        if (expected && expected !== ev.sourceFileHash) return true;
      }
      return false;
    });
    if (!stale) return a;
    return {
      ...a,
      reviewStatus: 'stale' as const,
      note: `${a.note ?? ''} Evidence became stale or missing after source refresh.`.trim(),
      claimsRequirementSatisfaction: false as const,
    };
  });

  const snapshot: DocumentationSnapshot = {
    ...discoverySnapshot,
    features,
    requirements,
    documentationRevision: discoverySnapshot.documentationRevision + 1,
    analysisLimitations: unique([
      ...discoverySnapshot.analysisLimitations,
      'Human-defined features and approved requirements are preserved across observation refresh.',
      'Association is not proof of requirement satisfaction.',
      'Local approval metadata is not cryptographic identity verification.',
    ]),
  };

  return {
    snapshot,
    store: { ...store, requirements, associations, humanFeatures },
  };
}

export function inspectRequirementHistory(
  store: RequirementStore,
  logicalId: string,
): readonly ApprovedRequirement[] {
  const base = logicalId.startsWith('req:') ? logicalId.split('@')[0]! : logicalId;
  return store.requirements
    .filter((r) => r.id === base || r.id.startsWith(`${base}@`) || r.supersedesRequirementId?.startsWith(base))
    .sort((a, b) => a.revision - b.revision || a.id.localeCompare(b.id));
}

function makeAssociation(input: {
  readonly kind: RequirementAssociationKind;
  readonly requirementId: string;
  readonly requirementRevision: number;
  readonly targetId: string;
  readonly origin: RequirementAssociationOrigin;
  readonly reviewStatus: AssociationReviewStatus;
  readonly confidence?: RequirementAssociationRecord['confidence'];
  readonly evidenceIds?: readonly string[];
  readonly suggestionReasons?: readonly string[];
  readonly reviewedBy?: string;
  readonly reviewedAt?: string;
  readonly note?: string;
}): RequirementAssociationRecord {
  return {
    id: relationshipLogicalId({
      kind: `req-assoc:${input.kind}:${input.reviewStatus}`,
      fromId: `${input.requirementId}@${input.requirementRevision}`,
      toId: input.targetId,
    }),
    kind: input.kind,
    requirementId: input.requirementId,
    requirementRevision: input.requirementRevision,
    targetId: input.targetId,
    origin: input.origin,
    reviewStatus: input.reviewStatus,
    confidence: input.confidence ?? 'medium',
    evidenceIds: input.evidenceIds ? [...input.evidenceIds] : undefined,
    suggestionReasons: input.suggestionReasons ? [...input.suggestionReasons] : undefined,
    reviewedBy: input.reviewedBy,
    reviewedAt: input.reviewedAt,
    note: input.note,
    claimsRequirementSatisfaction: false,
  };
}

function requireById(store: RequirementStore, id: string): ApprovedRequirement {
  const req = store.requirements.find((r) => r.id === id);
  if (!req) throw new RequirementLifecycleError(`Unknown requirement: ${id}`);
  return req;
}

function replaceRequirement(store: RequirementStore, next: ApprovedRequirement): RequirementStore {
  const others = store.requirements.filter((r) => r.id !== next.id);
  return {
    ...store,
    requirements: [...others, next].sort((a, b) => a.id.localeCompare(b.id) || a.revision - b.revision),
  };
}

function upsertAssociation(
  list: readonly RequirementAssociationRecord[],
  next: RequirementAssociationRecord,
): RequirementAssociationRecord[] {
  const others = list.filter((a) => a.id !== next.id);
  return [...others, next].sort((a, b) => a.id.localeCompare(b.id));
}

function mergeRequirementRecords(
  fromSnapshot: readonly ApprovedRequirement[],
  fromStore: readonly ApprovedRequirement[],
): ApprovedRequirement[] {
  const byId = new Map<string, ApprovedRequirement>();
  for (const r of fromSnapshot) byId.set(r.id, r);
  for (const stored of fromStore) {
    // Store always wins for approved/superseded/deprecated human records
    byId.set(stored.id, stored);
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function revisionKey(id: string, revision: number): string {
  if (id.includes('@')) return id;
  return `${id}@v${revision}`;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}
