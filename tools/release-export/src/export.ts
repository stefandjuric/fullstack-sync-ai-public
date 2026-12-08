import fs from 'node:fs';
import path from 'node:path';
import { sha256JsonCanonical } from './hash.ts';
import { buildExportPlan, listIncludedPaths } from './plan.ts';
import {
  assertRelativeSafe,
  detectSymlinkEscape,
  hasCaseInsensitiveCollision,
  normalizeRelative,
  resolveInsideRoot,
} from './paths.ts';
import { sourceIntegrityFingerprint } from './provenance.ts';
import type {
  ExportResult,
  InternalExportManifest,
  PublicExportManifest,
  ReleaseExportPolicy,
  ReleaseStatus,
  ValidationFinding,
} from './types.ts';

export interface ExportOptions {
  readonly repoRoot: string;
  readonly policy: ReleaseExportPolicy;
  readonly stagingDir: string;
  readonly dryRun?: boolean;
}

function validateStagingDestination(
  repoRoot: string,
  stagingDir: string,
  policy: ReleaseExportPolicy,
): { ok: true; absolute: string; relative: string } | { ok: false; finding: ValidationFinding } {
  if (path.isAbsolute(stagingDir) && !stagingDir.startsWith(path.resolve(repoRoot))) {
    // Allow absolute only when inside repo (e.g. resolved .local/...)
  }
  const abs = path.resolve(stagingDir);
  const repoAbs = path.resolve(repoRoot);
  if (!(abs === repoAbs || abs.startsWith(repoAbs + path.sep))) {
    return {
      ok: false,
      finding: {
        category: 'UNSAFE_DESTINATION',
        severity: 'critical',
        requiredReviewAction: 'Use a staging directory inside the repository ignored tree.',
        blocksPublication: true,
        safeDetail: 'Destination escapes repository root',
      },
    };
  }
  const relative = normalizeRelative(path.relative(repoAbs, abs));
  if (!relative.startsWith('.local/')) {
    return {
      ok: false,
      finding: {
        category: 'UNSAFE_DESTINATION',
        severity: 'critical',
        relativePath: relative,
        requiredReviewAction: 'Staging must be under ignored .local/.',
        blocksPublication: true,
        safeDetail: 'Destination not under .local/',
      },
    };
  }
  if (policy.staging.refuseOverwriteUnrelated && fs.existsSync(abs)) {
    const marker = path.join(abs, 'release-export-manifest.public.json');
    const hasContent = fs.existsSync(abs) && fs.readdirSync(abs).length > 0;
    if (hasContent && !fs.existsSync(marker)) {
      return {
        ok: false,
        finding: {
          category: 'UNSAFE_DESTINATION',
          severity: 'critical',
          relativePath: relative,
          requiredReviewAction: 'Refuse overwriting unrelated directory; choose empty or prior export staging.',
          blocksPublication: true,
          safeDetail: 'Non-empty destination without prior export marker',
        },
      };
    }
  }
  return { ok: true, absolute: abs, relative };
}

export function executeExport(options: ExportOptions): ExportResult {
  const { repoRoot, policy } = options;
  const before = sourceIntegrityFingerprint(repoRoot);
  const plan = buildExportPlan(repoRoot, policy);
  const findings: ValidationFinding[] = [...plan.findings];

  const dest = validateStagingDestination(repoRoot, options.stagingDir, policy);
  if (!dest.ok) {
    findings.push(dest.finding);
    return failedResult(plan, findings, options.stagingDir, before, before, 'BLOCKED');
  }

  const included = listIncludedPaths(plan);
  const collision = hasCaseInsensitiveCollision(included);
  if (collision) {
    findings.push({
      category: 'DESTINATION_COLLISION',
      severity: 'critical',
      requiredReviewAction: 'Resolve case-insensitive path collisions.',
      blocksPublication: true,
      safeDetail: collision,
    });
    return failedResult(plan, findings, dest.relative, before, before, 'EXPORT_VALIDATION_FAILED');
  }

  if (options.dryRun) {
    const publicManifest = buildPublicManifest(plan, findings);
    const internalManifest = buildInternalManifest(publicManifest, findings, dest.relative, before, before, plan);
    return {
      status: plan.status === 'BLOCKED' ? 'BLOCKED' : 'PLAN_READY',
      stagingRelativeDir: dest.relative,
      plan: { ...plan, findings },
      publicManifest,
      internalManifest,
      copiedFileCount: 0,
      copiedBytes: 0,
    };
  }

  // Recreate staging cleanly when it is a prior export or empty
  if (fs.existsSync(dest.absolute)) {
    fs.rmSync(dest.absolute, { recursive: true, force: true });
  }
  fs.mkdirSync(dest.absolute, { recursive: true });

  let copiedBytes = 0;
  let copiedFileCount = 0;

  for (const rel of included) {
    const src = resolveInsideRoot(repoRoot, rel);
    if (!src.ok) {
      findings.push({
        category: 'PATH_TRAVERSAL',
        severity: 'critical',
        relativePath: rel,
        requiredReviewAction: 'Reject unsafe source path.',
        blocksPublication: true,
        safeDetail: src.reason,
      });
      return failedResult(plan, findings, dest.relative, before, sourceIntegrityFingerprint(repoRoot), 'EXPORT_VALIDATION_FAILED');
    }
    if (fs.lstatSync(src.absolute).isSymbolicLink()) {
      const escape = detectSymlinkEscape(src.absolute, [repoRoot]);
      if (escape.escaped) {
        findings.push({
          category: 'EXTERNAL_SYMLINK',
          severity: 'critical',
          relativePath: rel,
          requiredReviewAction: 'Reject external symlink.',
          blocksPublication: true,
          safeDetail: escape.reason,
        });
        return failedResult(plan, findings, dest.relative, before, sourceIntegrityFingerprint(repoRoot), 'EXPORT_VALIDATION_FAILED');
      }
    }

    const outCheck = assertRelativeSafe(rel);
    if (!outCheck.ok) {
      findings.push({
        category: 'PATH_TRAVERSAL',
        severity: 'critical',
        relativePath: rel,
        requiredReviewAction: 'Reject unsafe destination relative path.',
        blocksPublication: true,
        safeDetail: outCheck.reason,
      });
      return failedResult(plan, findings, dest.relative, before, sourceIntegrityFingerprint(repoRoot), 'EXPORT_VALIDATION_FAILED');
    }

    const target = path.join(dest.absolute, outCheck.normalized);
    const targetResolved = path.resolve(target);
    if (!targetResolved.startsWith(dest.absolute + path.sep) && targetResolved !== dest.absolute) {
      findings.push({
        category: 'UNSAFE_DESTINATION',
        severity: 'critical',
        relativePath: rel,
        requiredReviewAction: 'Reject write outside staging.',
        blocksPublication: true,
        safeDetail: 'Destination containment failure',
      });
      return failedResult(plan, findings, dest.relative, before, sourceIntegrityFingerprint(repoRoot), 'EXPORT_VALIDATION_FAILED');
    }

    fs.mkdirSync(path.dirname(targetResolved), { recursive: true });
    if (fs.existsSync(targetResolved)) {
      findings.push({
        category: 'DESTINATION_COLLISION',
        severity: 'critical',
        relativePath: rel,
        requiredReviewAction: 'Resolve duplicate destination paths.',
        blocksPublication: true,
        safeDetail: 'Duplicate destination path',
      });
      return failedResult(plan, findings, dest.relative, before, sourceIntegrityFingerprint(repoRoot), 'EXPORT_VALIDATION_FAILED');
    }
    fs.copyFileSync(src.absolute, targetResolved);
    copiedBytes += fs.statSync(targetResolved).size;
    copiedFileCount += 1;
  }

  const after = sourceIntegrityFingerprint(repoRoot);
  if (after !== before) {
    findings.push({
      category: 'SOURCE_TREE_MUTATION',
      severity: 'critical',
      requiredReviewAction: 'Export must not modify the source working tree.',
      blocksPublication: true,
      safeDetail: 'Source integrity fingerprint changed during export',
    });
  }

  const status: ReleaseStatus = deriveExportStatus(findings, plan.status);
  const publicManifest = buildPublicManifest({ ...plan, findings, status }, findings);
  const internalManifest = buildInternalManifest(
    publicManifest,
    findings,
    dest.relative,
    before,
    after,
    plan,
  );

  fs.writeFileSync(
    path.join(dest.absolute, 'release-export-manifest.public.json'),
    `${JSON.stringify(publicManifest, null, 2)}\n`,
    'utf8',
  );
  fs.writeFileSync(
    path.join(dest.absolute, 'release-export-manifest.internal.json'),
    `${JSON.stringify(internalManifest, null, 2)}\n`,
    'utf8',
  );

  return {
    status,
    stagingRelativeDir: dest.relative,
    plan: { ...plan, findings, status },
    publicManifest,
    internalManifest,
    copiedFileCount,
    copiedBytes,
  };
}

function deriveExportStatus(findings: readonly ValidationFinding[], planStatus: ReleaseStatus): ReleaseStatus {
  if (findings.some((f) => f.category === 'SOURCE_TREE_MUTATION')) return 'BLOCKED';
  if (
    findings.some((f) =>
      ['PATH_TRAVERSAL', 'EXTERNAL_SYMLINK', 'UNSAFE_DESTINATION', 'DESTINATION_COLLISION'].includes(f.category),
    )
  ) {
    return 'EXPORT_VALIDATION_FAILED';
  }
  if (planStatus === 'BLOCKED') return 'BLOCKED';
  // Successful staging still cannot be publication-ready
  if (findings.some((f) => f.blocksPublication)) return 'NOT_READY_FOR_PUBLICATION';
  return 'EXPORT_CREATED';
}

function failedResult(
  plan: ExportResult['plan'],
  findings: ValidationFinding[],
  stagingRelativeDir: string,
  before: string,
  after: string,
  status: ReleaseStatus,
): ExportResult {
  const publicManifest = buildPublicManifest({ ...plan, findings, status }, findings);
  const internalManifest = buildInternalManifest(publicManifest, findings, stagingRelativeDir, before, after, plan);
  return {
    status,
    stagingRelativeDir,
    plan: { ...plan, findings, status },
    publicManifest,
    internalManifest,
    copiedFileCount: 0,
    copiedBytes: 0,
  };
}

function buildPublicManifest(
  plan: ExportResult['plan'],
  findings: readonly ValidationFinding[],
): PublicExportManifest {
  const files = plan.candidates
    .filter((c) => c.include)
    .map((c) => ({
      path: c.relativePath,
      classification: c.classification,
      provenance: c.provenance,
      sha256: c.sha256,
      sizeBytes: c.sizeBytes,
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const contentManifestSha256 = sha256JsonCanonical(files);
  const findingCategories = [...new Set(findings.map((f) => f.category))].sort();

  // Public manifest must not include private absolute paths or secret values
  for (const f of findings) {
    if (f.safeDetail && /\/home\/|\/Users\//.test(f.safeDetail)) {
      findingCategories.push('PRIVATE_METADATA_IN_PUBLIC_MANIFEST');
    }
  }

  let licenseStatus: PublicExportManifest['licenseStatus'] = 'UNAPPROVED';
  if (!plan.licenseStatus.licenseFilePresent) licenseStatus = 'MISSING';
  else if (plan.licenseStatus.incorrectMitStampDetected) licenseStatus = 'INCONSISTENT_PREVIEW_STAMP';
  else if (plan.licenseStatus.approved) licenseStatus = 'APACHE_2_0_APPLIED_PUBLICATION_PENDING';

  return {
    schemaVersion: '1.0.0',
    policyVersion: plan.policyVersion,
    exportStatus: plan.status,
    publicationEligibility: 'NOT_READY_FOR_PUBLICATION',
    sourceHead: plan.sourceRepositoryIdentity.head,
    sourceBranch: plan.sourceRepositoryIdentity.branch,
    workingTreeDirty: plan.workingTree.dirty,
    files,
    contentManifestSha256,
    requiredWorkspacePackages: plan.packageClosure.requiredPresent,
    excludedContentCategories: plan.excludedCategories,
    findingCategories: [...new Set(findingCategories)].sort(),
    humanReviewRequired: findings.some((f) => f.blocksPublication),
    licenseStatus,
    packageClosureComplete: plan.packageClosure.requiredMissing.length === 0,
    passiveDependencyPresent: plan.packageClosure.passiveImportPathPresent,
  };
}

function buildInternalManifest(
  publicManifest: PublicExportManifest,
  findings: readonly ValidationFinding[],
  stagingRelativeDir: string,
  before: string,
  after: string,
  plan: ExportResult['plan'],
): InternalExportManifest {
  return {
    ...publicManifest,
    internalAudit: {
      findingCount: findings.length,
      findings,
      stagingDirBasename: path.posix.basename(normalizeRelative(stagingRelativeDir)),
      sourceIntegrityBefore: sha256JsonCanonical(before),
      sourceIntegrityAfter: sha256JsonCanonical(after),
      f11_5PackagingBlockers: plan.packageClosure.packagingBlockersForF11_5,
    },
  };
}

export function defaultStagingDir(repoRoot: string, policy: ReleaseExportPolicy): string {
  return path.join(repoRoot, policy.staging.defaultRelativeDir);
}
