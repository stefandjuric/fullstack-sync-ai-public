/**
 * Context-facing passive intelligence contracts (F14.7).
 * Evidence remains owned by @fssync/intelligence; these types are the packed envelope surface.
 */

export const INTELLIGENCE_CONTEXT_SECTION_VERSION = '1.0.0' as const;

export const GENERATION_CONSISTENCY_REFS = [
  'coherent',
  'partial',
  'incomplete',
  'failed',
  'unknown',
] as const;
export type GenerationConsistencyRef = (typeof GENERATION_CONSISTENCY_REFS)[number];

export const EVIDENCE_CURRENCY = [
  'current',
  'stale',
  'missing',
  'corrupt',
  'incompatible',
  'unknown',
  'excluded',
] as const;
export type EvidenceCurrency = (typeof EVIDENCE_CURRENCY)[number];

export interface IntelligenceProviderAvailability {
  readonly providerId: string;
  readonly availability: string;
  readonly freshness: string;
  readonly currency: EvidenceCurrency;
  readonly reason?: string;
  readonly cacheKey?: string;
}

export interface IntelligenceCsnItem {
  readonly id: string;
  readonly qualifiedName: string;
  readonly kind: string;
  readonly elementCount: number;
  readonly operationCount: number;
  readonly annotationKeys: readonly string[];
  readonly claimClass: 'imported-tool-claim';
  readonly currency: EvidenceCurrency;
  readonly untrustedSourceData: true;
  readonly runtimeProven: false;
  /** Project-relative CDS file for the definition location (F15.3). */
  readonly file?: string;
  readonly startLine?: number;
  readonly startColumn?: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly spanCompleteness?: 'start-only' | 'name-token' | 'declaration-verified';
  readonly origin?:
    | 'compiler-declared'
    | 'source-verified'
    | 'inferred'
    | 'ambiguous'
    | 'unresolved';
  /** Source-file currency of the definition location. Distinct from `currency`. */
  readonly freshness?: 'current' | 'stale' | 'missing-source' | 'unknown';
  readonly confidence?: 'high' | 'medium' | 'low';
  readonly nameTokenEndLine?: number;
  readonly nameTokenEndColumn?: number;
  readonly candidates?: readonly {
    readonly file: string;
    readonly startLine: number;
    readonly startColumn: number;
    readonly endLine?: number;
    readonly endColumn?: number;
    readonly spanCompleteness?: 'start-only' | 'name-token' | 'declaration-verified';
    readonly kind?: string;
    readonly qualifiedName?: string;
    readonly reason: string;
  }[];
  /** F15.4: projection source FQN when this definition is a projection. */
  readonly projectionSource?: string;
  /** F15.4: included aspect/entity identities. */
  readonly includes?: readonly string[];
  /** F15.4: bounded element origin classifications. */
  readonly elementOrigins?: readonly {
    readonly elementName: string;
    readonly originKind: string;
    readonly originQualifiedName?: string;
    readonly originElementName?: string;
    readonly resolution: string;
    readonly confidence: 'high' | 'medium' | 'low';
    /** Omitted when the packer compacts lineage detail to fit the budget. */
    readonly reason?: string;
  }[];
  /** Lineage entries dropped from this item by budget compaction. */
  readonly lineageDetailOmitted?: number;
  /** F15.4: compact CSN-local lineage edges for this definition. */
  readonly lineage?: readonly {
    readonly kind: string;
    readonly to: string;
    readonly elementName?: string;
    readonly resolution: string;
    readonly confidence: 'high' | 'medium' | 'low';
    readonly freshness: 'current' | 'stale' | 'unknown';
    /** Omitted when the packer compacts lineage detail to fit the budget. */
    readonly reason?: string;
  }[];
}

export interface IntelligenceODataItem {
  readonly id: string;
  readonly qualifiedName: string;
  readonly kind: string;
  readonly claimClass: 'imported-tool-claim';
  readonly currency: EvidenceCurrency;
  readonly untrustedSourceData: true;
  readonly runtimeProven: false;
  /** F15.1 provenance when loaded from a multi-artifact inventory. */
  readonly artifactId?: string;
  readonly artifactPath?: string;
}

export interface IntelligenceODataOperationItem {
  readonly signature: string;
  readonly name: string;
  readonly kind: string;
  readonly claimClass: 'imported-tool-claim';
  readonly currency: EvidenceCurrency;
  readonly untrustedSourceData: true;
  readonly runtimeProven: false;
  readonly artifactId?: string;
  readonly artifactPath?: string;
}

export interface IntelligenceSarifItem {
  readonly findingId: string;
  readonly ruleId: string;
  readonly normalizedSeverity: string;
  readonly message: string;
  readonly file?: string;
  readonly claimClass: 'imported-tool-claim';
  readonly currency: EvidenceCurrency;
  readonly untrustedSourceData: true;
  readonly actionable: false;
}

/** Official SAP CAP documentation evidence from SNAPSHOT acquisition (F15-R2). */
export interface IntelligenceSapDocItem {
  readonly id: string;
  readonly title: string;
  readonly sourceUrl?: string;
  readonly headingPath?: string;
  readonly excerpt: string;
  readonly queryId?: string;
  readonly claimClass: 'imported-tool-claim';
  readonly currency: EvidenceCurrency;
  readonly untrustedSourceData: true;
  readonly technicalReferenceOnly: true;
  readonly notARequirement: true;
}

export interface IntelligenceCorrelationItem {
  readonly id: string;
  readonly relationshipType: string;
  readonly resolution: string;
  readonly matchMechanism: string;
  readonly sourceEvidenceId: string;
  readonly targetEvidenceId: string;
  readonly reason: string;
  readonly claimClass: 'imported-tool-claim' | 'inferred';
  readonly currency: EvidenceCurrency;
  readonly untrustedSourceData: true;
  readonly verifiedDependencyEdge: false;
  readonly satisfactionClaim?: 'unverified';
  readonly documentationApproved: false;
}

/**
 * F15.5 static CAP handler binding (one item per registration × service × event × target).
 * Static source observation correlated with imported model claims — never runtime proof.
 */
export interface IntelligenceCapHandlerItem {
  readonly bindingId: string;
  readonly registrationId: string;
  readonly file: string;
  readonly startLine: number;
  readonly startColumn: number;
  readonly phase: string;
  readonly service?: string;
  readonly serviceCandidates?: readonly string[];
  readonly event?: string;
  readonly eventKind: string;
  readonly target: string | null;
  readonly operation?: string;
  readonly resolution: string;
  /** Omitted when the packer compacts handler detail to fit the budget. */
  readonly reason?: string;
  readonly conditional?: true;
  readonly callback: {
    readonly form: string;
    readonly name?: string;
    readonly file?: string;
    readonly startLine?: number;
    readonly startColumn?: number;
  };
  readonly reqDataFields?: readonly string[];
  readonly related?: {
    readonly projectionSource?: string;
    readonly odataEntitySet?: string;
    readonly odataOperation?: string;
  };
  readonly claimClass: 'static-source-observation';
  readonly currency: EvidenceCurrency;
  readonly untrustedSourceData: true;
  readonly runtimeProven: false;
}

export interface IntelligenceDiagnostic {
  readonly code: string;
  readonly severity: 'info' | 'warning' | 'error';
  readonly message: string;
}

export interface IntelligenceContextSection {
  readonly sectionVersion: typeof INTELLIGENCE_CONTEXT_SECTION_VERSION;
  readonly enabled: true;
  readonly projectId?: string;
  readonly generationConsistencyRef: GenerationConsistencyRef;
  readonly providers: readonly IntelligenceProviderAvailability[];
  readonly csn: readonly IntelligenceCsnItem[];
  readonly odata: readonly IntelligenceODataItem[];
  readonly odataOperations: readonly IntelligenceODataOperationItem[];
  readonly sarif: readonly IntelligenceSarifItem[];
  readonly sapDocs: readonly IntelligenceSapDocItem[];
  readonly correlations: readonly IntelligenceCorrelationItem[];
  /** Present only when a persisted F15.5 handler snapshot exists. */
  readonly capHandlers?: readonly IntelligenceCapHandlerItem[];
  readonly diagnostics: readonly IntelligenceDiagnostic[];
  readonly notes: readonly string[];
  readonly omittedByBudget: {
    readonly csn: number;
    readonly odata: number;
    readonly odataOperations: number;
    readonly sarif: number;
    readonly sapDocs: number;
    readonly correlations: number;
    readonly capHandlers?: number;
  };
  readonly limits: {
    readonly maxCsn: number;
    readonly maxOData: number;
    readonly maxODataOperations: number;
    readonly maxSarif: number;
    readonly maxSapDocs: number;
    readonly maxCorrelations: number;
    readonly maxCorrelationDepth: number;
    readonly maxCapHandlers?: number;
  };
  readonly untrustedSourceData: true;
  readonly analysisCompleted: false;
  readonly importedClaimsAreNotVerifiedFacts: true;
}

/** Raw loaded contribution before task selection / packing. */
export interface PassiveIntelligenceContribution {
  readonly projectId?: string;
  readonly generationConsistencyRef: GenerationConsistencyRef;
  readonly providers: readonly IntelligenceProviderAvailability[];
  readonly csn: readonly IntelligenceCsnItem[];
  readonly odata: readonly IntelligenceODataItem[];
  readonly odataOperations: readonly IntelligenceODataOperationItem[];
  readonly sarif: readonly IntelligenceSarifItem[];
  readonly sapDocs: readonly IntelligenceSapDocItem[];
  readonly correlations: readonly IntelligenceCorrelationItem[];
  readonly capHandlers?: readonly IntelligenceCapHandlerItem[];
  readonly diagnostics: readonly IntelligenceDiagnostic[];
  readonly notes: readonly string[];
  readonly untrustedSourceData: true;
}

export interface IntelligenceSelectionLimits {
  readonly maxCsn?: number;
  readonly maxOData?: number;
  readonly maxODataOperations?: number;
  readonly maxSarif?: number;
  readonly maxSapDocs?: number;
  readonly maxCorrelations?: number;
  readonly maxCorrelationDepth?: number;
  readonly maxCapHandlers?: number;
  /** Max characters for the intelligence JSON object (UTF-16). */
  readonly characterBudget?: number;
}

export interface IntelligenceSelectionCap {
  maxCsn: number;
  maxOData: number;
  maxODataOperations: number;
  maxSarif: number;
  maxSapDocs: number;
  maxCorrelations: number;
  maxCorrelationDepth: number;
  maxCapHandlers?: number;
}

export const DEFAULT_MAX_CAP_HANDLERS = 24;

export const DEFAULT_INTELLIGENCE_SELECTION_LIMITS: IntelligenceSelectionCap = {
  maxCsn: 24,
  maxOData: 24,
  maxODataOperations: 16,
  maxSarif: 16,
  maxSapDocs: 12,
  maxCorrelations: 32,
  maxCorrelationDepth: 2,
};

/** Default share of the task characterBudget reserved for intelligence when enabled. */
export const DEFAULT_INTELLIGENCE_BUDGET_SHARE = 0.25;
export const DEFAULT_INTELLIGENCE_BUDGET_CAP = 12_000;
export const DEFAULT_INTELLIGENCE_BUDGET_FLOOR = 1_200;
