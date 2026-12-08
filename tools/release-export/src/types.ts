export type FileClassification =
  | 'PUBLIC_SOURCE'
  | 'PUBLIC_BUILD_INPUT'
  | 'PUBLIC_TEST'
  | 'PUBLIC_SYNTHETIC_FIXTURE'
  | 'PUBLIC_DOCUMENTATION'
  | 'INTERNAL_DOCUMENTATION'
  | 'PRIVATE_EVALUATION'
  | 'PRIVATE_PROJECT_MATERIAL'
  | 'GENERATED_ARTIFACT'
  | 'SENSITIVE_OR_REVIEW_REQUIRED'
  | 'UNKNOWN';

export type SourceProvenance =
  | 'TRACKED_COMMITTED'
  | 'TRACKED_MODIFIED'
  | 'UNTRACKED_ELIGIBLE'
  | 'IGNORED'
  | 'UNKNOWN';

export type ReleaseStatus =
  | 'PLAN_READY'
  | 'EXPORT_CREATED'
  | 'EXPORT_VALIDATION_FAILED'
  | 'REVIEW_REQUIRED'
  | 'BLOCKED'
  | 'NOT_READY_FOR_PUBLICATION';

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type FindingCategory =
  | 'PATH_TRAVERSAL'
  | 'UNSAFE_DESTINATION'
  | 'EXTERNAL_SYMLINK'
  | 'DESTINATION_COLLISION'
  | 'OVERSIZED_FILE'
  | 'UNSUPPORTED_FILE_TYPE'
  | 'UNKNOWN_CONTENT'
  | 'PRIVATE_EVALUATION'
  | 'PRIVATE_PROJECT_MATERIAL'
  | 'LOCAL_SNAPSHOT'
  | 'GIT_HISTORY'
  | 'ENVIRONMENT_CREDENTIALS'
  | 'HEURISTIC_SECRET_INDICATOR'
  | 'ABSOLUTE_DEVELOPER_PATH'
  | 'MISSING_WORKSPACE_DEPENDENCY'
  | 'UNVERIFIED_FIXTURE_PROVENANCE'
  | 'UNAPPROVED_LICENSE'
  | 'INCORRECT_LICENSE_STAMP'
  | 'PASSIVE_DEPENDENCY_OMISSION_RISK'
  | 'SOURCE_TREE_MUTATION'
  | 'PRIVATE_METADATA_IN_PUBLIC_MANIFEST'
  | 'POLICY_VIOLATION'
  | 'HUMAN_REVIEW_REQUIRED';

export interface ReleaseExportPolicy {
  readonly schemaVersion: string;
  readonly policyVersion: string;
  readonly productIntent: {
    readonly releaseLabel: string;
    readonly publicationEligibilityDefault: 'NOT_READY_FOR_PUBLICATION';
    readonly controlledExecution: string;
    readonly preferredLicenseCandidate: string;
    readonly licenseApproved: boolean;
  };
  readonly requiredWorkspacePackages: readonly string[];
  readonly optionalWorkspacePackages: readonly string[];
  readonly packagePathByName: Readonly<Record<string, string>>;
  readonly passiveExecutionNotes: {
    readonly runtimeDependency: string;
    readonly publicImportPath: string;
    readonly executionEntryPointsMustRemainDisabled: boolean;
    readonly f11_5PackagingBlocker: string;
  };
  readonly allowedSourceDirectories: readonly string[];
  readonly allowedPackageManifests: readonly string[];
  readonly allowedBuildConfiguration: readonly string[];
  readonly allowedTestDirectories: readonly string[];
  readonly allowedSyntheticFixtures: readonly string[];
  readonly allowedPublicDocumentation: readonly string[];
  readonly allowedPublicExamples: readonly string[];
  readonly allowedReleaseMetadata: readonly string[];
  readonly allowedRootFiles: readonly string[];
  readonly excludedDirectories: readonly string[];
  readonly excludedDirectoryPrefixes: readonly string[];
  readonly excludedFilePatterns: readonly string[];
  readonly humanReviewRequiredCategories: readonly string[];
  readonly maxFileSizeBytes: number;
  readonly maxExportSizeBytes: number;
  readonly symlinkPolicy: string;
  readonly binaryArtifactPolicy: string;
  readonly allowedTextExtensions: readonly string[];
  readonly allowedExtensionlessBasenames: readonly string[];
  readonly privateProjectMarkers: readonly string[];
  readonly staging: {
    readonly defaultRelativeDir: string;
    readonly requireIgnoredDestination: boolean;
    readonly refuseOverwriteUnrelated: boolean;
  };
  readonly statuses: readonly ReleaseStatus[];
  readonly bestPublicDemoFixtureCandidate: string;
}

export interface ValidationFinding {
  readonly category: FindingCategory;
  readonly severity: FindingSeverity;
  readonly relativePath?: string;
  readonly location?: string;
  readonly requiredReviewAction: string;
  readonly blocksPublication: boolean;
  /** Never contains secret values — safe metadata only. */
  readonly safeDetail?: string;
}

export interface CandidateFile {
  readonly relativePath: string;
  readonly classification: FileClassification;
  readonly provenance: SourceProvenance;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly include: boolean;
  readonly exclusionReason?: string;
  readonly reviewRequired: boolean;
}

export interface PackageClosureAssessment {
  readonly requiredPresent: readonly string[];
  readonly requiredMissing: readonly string[];
  readonly optionalPresent: readonly string[];
  readonly optionalMissing: readonly string[];
  readonly passiveImportPathPresent: boolean;
  readonly packagingBlockersForF11_5: readonly string[];
}

export interface WorkingTreeProvenance {
  readonly head: string;
  readonly branch: string | null;
  readonly dirty: boolean;
  readonly trackedCommittedCount: number;
  readonly trackedModifiedCount: number;
  readonly untrackedEligibleCount: number;
  readonly ignoredSkippedCount: number;
}

export interface ExportPlan {
  readonly schemaVersion: string;
  readonly policyVersion: string;
  readonly status: ReleaseStatus;
  readonly sourceRepositoryIdentity: {
    readonly toplevelBasename: string;
    readonly head: string;
    readonly branch: string | null;
  };
  readonly workingTree: WorkingTreeProvenance;
  readonly candidates: readonly CandidateFile[];
  readonly excludedCategories: readonly string[];
  readonly findings: readonly ValidationFinding[];
  readonly packageClosure: PackageClosureAssessment;
  readonly licenseStatus: {
    readonly approved: boolean;
    readonly preferredCandidate: string;
    readonly licenseFilePresent: boolean;
    readonly incorrectMitStampDetected: boolean;
  };
  readonly publicationEligibility: 'NOT_READY_FOR_PUBLICATION';
  readonly totals: {
    readonly plannedIncludeCount: number;
    readonly plannedIncludeBytes: number;
    readonly reviewRequiredCount: number;
  };
}

export interface PublicExportManifest {
  readonly schemaVersion: string;
  readonly policyVersion: string;
  readonly exportStatus: ReleaseStatus;
  readonly publicationEligibility: 'NOT_READY_FOR_PUBLICATION';
  readonly sourceHead: string;
  readonly sourceBranch: string | null;
  readonly workingTreeDirty: boolean;
  readonly files: readonly {
    readonly path: string;
    readonly classification: FileClassification;
    readonly provenance: SourceProvenance;
    readonly sha256: string;
    readonly sizeBytes: number;
  }[];
  readonly contentManifestSha256: string;
  readonly requiredWorkspacePackages: readonly string[];
  readonly excludedContentCategories: readonly string[];
  readonly findingCategories: readonly FindingCategory[];
  readonly humanReviewRequired: boolean;
  readonly licenseStatus:
    | 'UNAPPROVED'
    | 'MISSING'
    | 'INCONSISTENT_PREVIEW_STAMP'
    | 'APACHE_2_0_APPLIED_PUBLICATION_PENDING';
  readonly packageClosureComplete: boolean;
  readonly passiveDependencyPresent: boolean;
}

export interface InternalExportManifest extends PublicExportManifest {
  readonly internalAudit: {
    readonly findingCount: number;
    readonly findings: readonly ValidationFinding[];
    readonly stagingDirBasename: string;
    readonly sourceIntegrityBefore: string;
    readonly sourceIntegrityAfter: string;
    readonly f11_5PackagingBlockers: readonly string[];
  };
}

export interface ExportResult {
  readonly status: ReleaseStatus;
  readonly stagingRelativeDir: string;
  readonly plan: ExportPlan;
  readonly publicManifest: PublicExportManifest;
  readonly internalManifest: InternalExportManifest;
  readonly copiedFileCount: number;
  readonly copiedBytes: number;
}
