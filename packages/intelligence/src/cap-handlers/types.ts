import type {
  CapCallbackForm,
  CapHandlerObservationLimits,
  CapHandlerPhase,
  CapReceiverKind,
  CapScopeExportForm,
  CapScopeKind,
  CapSelectorForm,
  CapSourceSpan,
} from '@fssync/react-analyzer';
import type { CsnImportSnapshot } from '../csn/types.js';
import type { ODataImportSnapshot } from '../odata/types.js';
import type {
  AnalysisCompleteness,
  ArtifactAvailability,
  FreshnessState,
  ProviderDiagnostic,
} from '../types.js';

export const CAP_HANDLERS_PROVIDER_ID = 'sap-cap-handlers' as const;
export const CAP_HANDLERS_PROVIDER_VERSION = '0.1.0' as const;
export const CAP_HANDLERS_SCHEMA_VERSION = '1.0.0' as const;

export const CAP_HANDLER_RESOLUTIONS = [
  'exact',
  'wildcard',
  'inferred',
  'ambiguous',
  'unresolved',
] as const;
export type CapHandlerResolution = (typeof CAP_HANDLER_RESOLUTIONS)[number];

export const CAP_HANDLER_EVENT_KINDS = [
  'crud',
  'draft',
  'bound-action',
  'bound-function',
  'unbound-action',
  'unbound-function',
  'declared-event',
  'error',
  'wildcard',
  'dynamic',
  'unknown',
] as const;
export type CapHandlerEventKind = (typeof CAP_HANDLER_EVENT_KINDS)[number];

/** How an implementation file was tied to a CSN service, in upstream precedence order. */
export const CAP_SERVICE_BINDING_AUTHORITIES = [
  'impl-annotation',
  'sibling-convention',
  'config-impl',
] as const;
export type CapServiceBindingAuthority = (typeof CAP_SERVICE_BINDING_AUTHORITIES)[number];

export type CapServiceResolution = 'exact' | 'ambiguous' | 'unresolved';

export interface CapServiceImplementation {
  readonly service: string;
  /** Project-relative `.cds` file that declares the service, when known. */
  readonly cdsFile?: string;
  readonly resolution: CapServiceResolution;
  readonly authority?: CapServiceBindingAuthority;
  /** Project-relative implementation file. */
  readonly implFile?: string;
  readonly scopeId?: string;
  /** Export key selected via `impl[name]`; absent for default / module.exports. */
  readonly exportKey?: string;
  readonly reason: string;
  /** Lower-precedence implementation files that upstream would not load. */
  readonly superseded?: readonly { readonly file: string; readonly authority: CapServiceBindingAuthority }[];
}

export interface CapHandlerScope {
  readonly id: string;
  readonly file: string;
  readonly kind: CapScopeKind;
  readonly exportForm: CapScopeExportForm;
  readonly exportKey?: string;
  readonly name?: string;
  readonly serviceImplWrapper: boolean;
  readonly span: CapSourceSpan;
  readonly serviceResolution: CapServiceResolution;
  /** Services bound to this scope (exact only). */
  readonly services: readonly string[];
  readonly authority?: CapServiceBindingAuthority;
  /** Name/file-name hints for unbound scopes. Never sufficient for a claim. */
  readonly serviceCandidates?: readonly string[];
  readonly reason: string;
}

export interface CapHandlerSelector {
  readonly form: CapSelectorForm;
  readonly values: readonly string[];
  readonly namespace?: string;
  readonly text: string;
  readonly unresolvedReason?: string;
}

export interface CapHandlerCallback {
  readonly form: CapCallbackForm;
  readonly name?: string;
  readonly file?: string;
  readonly span?: CapSourceSpan;
  readonly importSpecifier?: string;
  readonly unresolvedReason?: string;
  readonly requestParameter?: string;
  readonly reqDataFields: readonly string[];
  readonly reqMembers: readonly string[];
  readonly entityReferences: readonly string[];
}

export interface CapHandlerRelatedModel {
  /** `projected-from` source of the target entity (CSN). */
  readonly projectionSource?: string;
  readonly projectionResolution?: 'exact' | 'inferred' | 'ambiguous' | 'unresolved';
  readonly odataEntitySet?: string;
  readonly odataOperation?: string;
}

export interface CapHandlerBinding {
  readonly id: string;
  readonly service?: string;
  readonly serviceCandidates?: readonly string[];
  readonly phase: CapHandlerPhase;
  /** Canonical upstream event name (`READ`, `CREATE`, custom name, `*`). */
  readonly event?: string;
  readonly eventKind: CapHandlerEventKind;
  /** Qualified CSN target entity; `null` for service-level registrations. */
  readonly target: string | null;
  /** Qualified CSN operation / event identity when the event names one. */
  readonly operation?: string;
  readonly operationCandidates?: readonly string[];
  readonly resolution: CapHandlerResolution;
  readonly reason: string;
  readonly related?: CapHandlerRelatedModel;
}

export interface CapHandlerRegistration {
  readonly id: string;
  readonly file: string;
  readonly scopeId: string;
  readonly phase: CapHandlerPhase;
  readonly receiverKind: CapReceiverKind;
  readonly span: CapSourceSpan;
  readonly event: CapHandlerSelector;
  readonly target: CapHandlerSelector;
  readonly callback: CapHandlerCallback;
  readonly conditional: boolean;
  readonly inLoop: boolean;
  readonly nestedFunction: boolean;
  readonly bindings: readonly CapHandlerBinding[];
}

export interface CapHandlerModelBasis {
  readonly csnAvailable: boolean;
  readonly csnContentHash?: string;
  readonly csnSourceSnapshotId?: string;
  readonly odataAvailable: boolean;
  readonly odataDefinitionCount: number;
}

export interface CapHandlerSnapshotCounts {
  readonly files: number;
  readonly scopes: number;
  readonly registrations: number;
  readonly bindings: number;
  readonly byResolution: Readonly<Record<CapHandlerResolution, number>>;
}

export interface CapHandlerSnapshot {
  readonly schemaVersion: typeof CAP_HANDLERS_SCHEMA_VERSION;
  readonly providerId: typeof CAP_HANDLERS_PROVIDER_ID;
  readonly providerVersion: typeof CAP_HANDLERS_PROVIDER_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly importedAt: string;
  /** Static source observation correlated with imported model claims. Never runtime proof. */
  readonly claimClass: 'static-source-observation';
  readonly runtimeProven: false;
  readonly modelBasis: CapHandlerModelBasis;
  /** SHA-256 of every candidate handler source file that was listed. */
  readonly fileHashes: Readonly<Record<string, string>>;
  readonly configHash?: string;
  readonly services: readonly CapServiceImplementation[];
  readonly scopes: readonly CapHandlerScope[];
  readonly registrations: readonly CapHandlerRegistration[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly completeness: AnalysisCompleteness;
  readonly freshness: FreshnessState;
  readonly counts: CapHandlerSnapshotCounts;
  readonly limits: CapHandlerObservationLimits;
  readonly cacheKey: string;
}

export interface CapHandlerImportRequest {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  /** Defaults to the persisted CSN snapshot under `.fssync/intelligence/`. */
  readonly csn?: CsnImportSnapshot | null;
  /** Defaults to the persisted OData snapshot (aggregate) when present. */
  readonly odata?: ODataImportSnapshot | null;
  readonly limits?: Partial<CapHandlerObservationLimits>;
  readonly nowIso?: string;
}

export type CapHandlerFileFreshness = 'current' | 'changed' | 'missing-source' | 'added';

export interface CapHandlerFreshnessReport {
  readonly freshness: 'current' | 'stale';
  readonly csn: 'current' | 'stale' | 'unavailable';
  readonly config: 'current' | 'stale';
  readonly files: readonly { readonly file: string; readonly state: CapHandlerFileFreshness }[];
  /** Registration ids whose declaring or callback file changed or disappeared. */
  readonly staleRegistrationIds: readonly string[];
  readonly reasons: readonly string[];
}

export interface LoadCapHandlersResult {
  readonly availability: ArtifactAvailability;
  readonly snapshot: CapHandlerSnapshot | null;
  readonly reason?: string;
}
