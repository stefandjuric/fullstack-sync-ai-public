import fs from 'node:fs';
import path from 'node:path';
import { classifyPath } from './classify.ts';
import { assessPackageClosure } from './closure.ts';
import { sha256File } from './hash.ts';
import {
  assertRelativeSafe,
  basenameOf,
  detectSymlinkEscape,
  normalizeRelative,
  pathUnderPrefix,
  resolveInsideRoot,
} from './paths.ts';
import { collectProvenanceMap, readGitIdentity } from './provenance.ts';
import { scanSensitiveContent } from './sensitive.ts';
import type {
  CandidateFile,
  ExportPlan,
  ReleaseExportPolicy,
  ReleaseStatus,
  SourceProvenance,
  ValidationFinding,
} from './types.ts';

function walkAllowlistedRoots(repoRoot: string, policy: ReleaseExportPolicy): string[] {
  const roots = new Set<string>();
  for (const p of [
    ...policy.allowedRootFiles,
    ...policy.allowedPackageManifests,
    ...policy.allowedBuildConfiguration,
    ...policy.allowedReleaseMetadata,
  ]) {
    roots.add(p);
  }
  for (const dir of [
    ...policy.allowedSourceDirectories,
    ...policy.allowedTestDirectories,
    ...policy.allowedSyntheticFixtures,
    ...policy.allowedPublicExamples,
  ]) {
    roots.add(dir);
  }
  for (const entry of policy.allowedPublicDocumentation) {
    roots.add(entry);
  }

  const files: string[] = [];
  for (const root of roots) {
    const resolved = resolveInsideRoot(repoRoot, root);
    if (!resolved.ok) continue;
    if (!fs.existsSync(resolved.absolute)) continue;
    const st = fs.lstatSync(resolved.absolute);
    if (st.isSymbolicLink()) {
      files.push(normalizeRelative(root));
      continue;
    }
    if (st.isFile()) {
      files.push(normalizeRelative(root));
      continue;
    }
    if (st.isDirectory()) {
      walkDir(repoRoot, resolved.absolute, files);
    }
  }
  return [...new Set(files)].sort();
}

function walkDir(repoRoot: string, absDir: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(absDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const abs = path.join(absDir, entry.name);
    const rel = normalizeRelative(path.relative(repoRoot, abs));
    if (
      entry.name === 'node_modules' ||
      entry.name === 'dist' ||
      entry.name === '.git' ||
      entry.name === 'coverage'
    ) {
      continue;
    }
    if (entry.isSymbolicLink()) {
      out.push(rel);
      continue;
    }
    if (entry.isDirectory()) {
      walkDir(repoRoot, abs, out);
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
}

function isProbablyBinary(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 8000));
  if (sample.includes(0)) return true;
  return false;
}

export function buildExportPlan(repoRoot: string, policy: ReleaseExportPolicy): ExportPlan {
  const identity = readGitIdentity(repoRoot);
  const { map: provenanceMap, summary, ignoredPaths } = collectProvenanceMap(repoRoot);
  const findings: ValidationFinding[] = [];
  const excludedCategories = new Set<string>();

  // Always record ignored private roots as exclusions
  for (const ignored of ignoredPaths) {
    excludedCategories.add(ignored.startsWith('.git') ? 'GIT_HISTORY' : ignored.startsWith('.local') ? 'LOCAL_SNAPSHOT' : 'IGNORED');
    findings.push({
      category: ignored.startsWith('.git')
        ? 'GIT_HISTORY'
        : ignored.startsWith('.local')
          ? 'LOCAL_SNAPSHOT'
          : 'UNKNOWN_CONTENT',
      severity: 'info',
      relativePath: ignored,
      requiredReviewAction: 'Confirm ignored roots remain out of export.',
      blocksPublication: false,
      safeDetail: 'Ignored/private root observed and excluded by default',
    });
  }

  const allowlistedPaths = walkAllowlistedRoots(repoRoot, policy);
  // Also consider provenance keys that might be allowlisted but not walked (edge)
  const candidatePaths = new Set<string>(allowlistedPaths);

  // Unknown untracked files under repo (sampled via provenance) must not silently enter —
  // record exclusions for untracked paths that are NOT allowlisted.
  for (const [rel, prov] of provenanceMap) {
    if (prov === 'UNTRACKED_ELIGIBLE' && !candidatePaths.has(rel)) {
      const classified = classifyPath(rel, prov, policy);
      if (!classified.include) {
        excludedCategories.add(classified.classification);
      }
    }
  }

  const candidates: CandidateFile[] = [];
  let plannedBytes = 0;

  for (const rel of [...candidatePaths].sort()) {
    const pathCheck = assertRelativeSafe(rel);
    if (!pathCheck.ok) {
      findings.push({
        category: 'PATH_TRAVERSAL',
        severity: 'critical',
        relativePath: rel,
        requiredReviewAction: 'Reject unsafe path.',
        blocksPublication: true,
        safeDetail: pathCheck.reason,
      });
      excludedCategories.add('PATH_TRAVERSAL');
      continue;
    }

    const resolved = resolveInsideRoot(repoRoot, pathCheck.normalized);
    if (!resolved.ok) {
      findings.push({
        category: 'PATH_TRAVERSAL',
        severity: 'critical',
        relativePath: rel,
        requiredReviewAction: 'Reject escaping path.',
        blocksPublication: true,
        safeDetail: resolved.reason,
      });
      continue;
    }

    if (!fs.existsSync(resolved.absolute)) continue;

    const lstat = fs.lstatSync(resolved.absolute);
    if (lstat.isSymbolicLink()) {
      const escape = detectSymlinkEscape(resolved.absolute, [repoRoot]);
      if (escape.escaped) {
        findings.push({
          category: 'EXTERNAL_SYMLINK',
          severity: 'critical',
          relativePath: rel,
          requiredReviewAction: 'Remove or replace external symlink.',
          blocksPublication: true,
          safeDetail: escape.reason,
        });
        excludedCategories.add('EXTERNAL_SYMLINK');
        candidates.push({
          relativePath: rel,
          classification: 'SENSITIVE_OR_REVIEW_REQUIRED',
          provenance: provenanceMap.get(rel) ?? 'UNKNOWN',
          sizeBytes: 0,
          sha256: '',
          include: false,
          exclusionReason: 'external symlink',
          reviewRequired: true,
        });
        continue;
      }
    }

    if (!lstat.isFile() && !lstat.isSymbolicLink()) continue;

    const provenance: SourceProvenance = provenanceMap.get(rel) ?? 'UNKNOWN';
    const classified = classifyPath(rel, provenance, policy);

    if (!classified.include) {
      excludedCategories.add(classified.classification);
      if (classified.reviewRequired) {
        findings.push({
          category:
            classified.classification === 'UNKNOWN'
              ? 'UNKNOWN_CONTENT'
              : classified.classification === 'PRIVATE_PROJECT_MATERIAL'
                ? 'PRIVATE_PROJECT_MATERIAL'
                : classified.classification === 'PRIVATE_EVALUATION'
                  ? 'PRIVATE_EVALUATION'
                  : 'HUMAN_REVIEW_REQUIRED',
          severity: classified.classification === 'UNKNOWN' ? 'high' : 'medium',
          relativePath: rel,
          requiredReviewAction: classified.exclusionReason ?? 'Review exclusion.',
          blocksPublication: classified.classification === 'UNKNOWN',
          safeDetail: classified.exclusionReason,
        });
      }
      candidates.push({
        relativePath: rel,
        classification: classified.classification,
        provenance,
        sizeBytes: lstat.isFile() ? lstat.size : 0,
        sha256: '',
        include: false,
        exclusionReason: classified.exclusionReason,
        reviewRequired: classified.reviewRequired,
      });
      continue;
    }

    if (lstat.size > policy.maxFileSizeBytes) {
      findings.push({
        category: 'OVERSIZED_FILE',
        severity: 'high',
        relativePath: rel,
        requiredReviewAction: 'Reduce file size or obtain explicit exception.',
        blocksPublication: true,
        safeDetail: `sizeBytes=${lstat.size} max=${policy.maxFileSizeBytes}`,
      });
      excludedCategories.add('OVERSIZED_FILE');
      candidates.push({
        relativePath: rel,
        classification: 'SENSITIVE_OR_REVIEW_REQUIRED',
        provenance,
        sizeBytes: lstat.size,
        sha256: '',
        include: false,
        exclusionReason: 'oversized file',
        reviewRequired: true,
      });
      continue;
    }

    // Unverified fixture outside allowlist already handled; allowlisted fixtures still get provenance note
    if (pathUnderPrefix(rel, 'fixtures') && classified.classification === 'PUBLIC_SYNTHETIC_FIXTURE') {
      // ok — allowlisted synthetic
    } else if (pathUnderPrefix(rel, 'fixtures')) {
      findings.push({
        category: 'UNVERIFIED_FIXTURE_PROVENANCE',
        severity: 'high',
        relativePath: rel,
        requiredReviewAction: 'Verify synthetic provenance before inclusion.',
        blocksPublication: true,
        safeDetail: 'Fixture not on synthetic allowlist',
      });
    }

    let text: string;
    try {
      const buf = fs.readFileSync(resolved.absolute);
      if (isProbablyBinary(buf)) {
        findings.push({
          category: 'UNSUPPORTED_FILE_TYPE',
          severity: 'high',
          relativePath: rel,
          requiredReviewAction: 'Unreviewed binary artifacts are excluded.',
          blocksPublication: true,
          safeDetail: 'Binary content detected',
        });
        excludedCategories.add('UNSUPPORTED_FILE_TYPE');
        candidates.push({
          relativePath: rel,
          classification: 'SENSITIVE_OR_REVIEW_REQUIRED',
          provenance,
          sizeBytes: lstat.size,
          sha256: '',
          include: false,
          exclusionReason: 'unreviewed binary',
          reviewRequired: true,
        });
        continue;
      }
      text = buf.toString('utf8');
    } catch {
      findings.push({
        category: 'POLICY_VIOLATION',
        severity: 'high',
        relativePath: rel,
        requiredReviewAction: 'Ensure file is readable.',
        blocksPublication: true,
        safeDetail: 'Unreadable file',
      });
      continue;
    }

    const sensitive = scanSensitiveContent({ relativePath: rel, text, isBinary: false });
    for (const f of sensitive) findings.push(f);

    // Environment credential files must be rejected even if somehow allowlisted
    if (sensitive.some((f) => f.category === 'ENVIRONMENT_CREDENTIALS')) {
      excludedCategories.add('ENVIRONMENT_CREDENTIALS');
      candidates.push({
        relativePath: rel,
        classification: 'SENSITIVE_OR_REVIEW_REQUIRED',
        provenance,
        sizeBytes: lstat.size,
        sha256: '',
        include: false,
        exclusionReason: 'environment credentials',
        reviewRequired: true,
      });
      continue;
    }

    const hash = sha256File(resolved.absolute);
    plannedBytes += lstat.size;
    candidates.push({
      relativePath: rel,
      classification: classified.classification,
      provenance,
      sizeBytes: lstat.size,
      sha256: hash,
      include: true,
      reviewRequired: sensitive.some((f) => f.blocksPublication),
    });
  }

  if (plannedBytes > policy.maxExportSizeBytes) {
    findings.push({
      category: 'OVERSIZED_FILE',
      severity: 'critical',
      requiredReviewAction: 'Reduce export scope.',
      blocksPublication: true,
      safeDetail: `plannedBytes=${plannedBytes} max=${policy.maxExportSizeBytes}`,
    });
  }

  const includedSet = new Set(candidates.filter((c) => c.include).map((c) => c.relativePath));
  const packageClosure = assessPackageClosure(repoRoot, policy, includedSet);

  if (packageClosure.requiredMissing.length > 0) {
    findings.push({
      category: 'MISSING_WORKSPACE_DEPENDENCY',
      severity: 'critical',
      requiredReviewAction: 'Restore required workspace packages before export.',
      blocksPublication: true,
      safeDetail: `missing=${packageClosure.requiredMissing.join(',')}`,
    });
  }
  if (!packageClosure.passiveImportPathPresent) {
    findings.push({
      category: 'PASSIVE_DEPENDENCY_OMISSION_RISK',
      severity: 'critical',
      requiredReviewAction: 'Ensure @fssync/test-execution/passive remains in package closure.',
      blocksPublication: true,
      safeDetail: 'passive.ts missing',
    });
  } else if (!includedSet.has(normalizeRelative(path.posix.join(policy.packagePathByName['@fssync/test-execution']!, 'src/passive.ts')))) {
    // if package dir included, passive should be among candidates
    const passiveRel = normalizeRelative(
      path.posix.join(policy.packagePathByName['@fssync/test-execution']!, 'src/passive.ts'),
    );
    if (!includedSet.has(passiveRel)) {
      findings.push({
        category: 'PASSIVE_DEPENDENCY_OMISSION_RISK',
        severity: 'critical',
        relativePath: passiveRel,
        requiredReviewAction: 'Do not omit passive execution-report interface from source export.',
        blocksPublication: true,
        safeDetail: 'passive entry not in include set',
      });
    }
  }

  const licenseFilePresent = fs.existsSync(path.join(repoRoot, 'LICENSE'));
  const noticeFilePresent = fs.existsSync(path.join(repoRoot, 'NOTICE'));
  const licenseApproved = policy.productIntent.licenseApproved === true;
  const packPreviewPath = path.join(repoRoot, 'scripts/pack-preview.mjs');
  let incorrectLicenseStampDetected = false;
  let apacheStampDetected = false;
  if (fs.existsSync(packPreviewPath)) {
    const packText = fs.readFileSync(packPreviewPath, 'utf8');
    incorrectLicenseStampDetected = /license:\s*['"]MIT['"]/.test(packText);
    apacheStampDetected = /license:\s*['"]Apache-2\.0['"]/.test(packText);
    if (!licenseApproved && apacheStampDetected) {
      incorrectLicenseStampDetected = true;
    }
  }

  if (!licenseApproved) {
    findings.push({
      category: 'UNAPPROVED_LICENSE',
      severity: 'critical',
      requiredReviewAction: 'Complete license decision checklist; do not add LICENSE until owner approval.',
      blocksPublication: true,
      safeDetail: licenseFilePresent
        ? 'LICENSE file present but policy.licenseApproved=false'
        : 'No LICENSE file; licenseApproved=false',
    });
  } else if (!licenseFilePresent) {
    findings.push({
      category: 'UNAPPROVED_LICENSE',
      severity: 'critical',
      requiredReviewAction: 'Owner approved Apache-2.0 but LICENSE file is missing from repository root.',
      blocksPublication: true,
      safeDetail: 'licenseApproved=true but LICENSE file absent',
    });
  } else if (!noticeFilePresent) {
    findings.push({
      category: 'UNAPPROVED_LICENSE',
      severity: 'high',
      requiredReviewAction: 'Add NOTICE with third-party attribution for Apache-2.0 redistribution.',
      blocksPublication: true,
      safeDetail: 'licenseApproved=true but NOTICE file absent',
    });
  } else if (!apacheStampDetected && fs.existsSync(packPreviewPath)) {
    findings.push({
      category: 'INCORRECT_LICENSE_STAMP',
      severity: 'high',
      relativePath: 'scripts/pack-preview.mjs',
      requiredReviewAction: 'Stamp preview package license Apache-2.0 after Decision A; keep private:true.',
      blocksPublication: true,
      safeDetail: 'Preview pack missing Apache-2.0 stamp after license approval',
    });
  }
  if (incorrectLicenseStampDetected) {
    findings.push({
      category: 'INCORRECT_LICENSE_STAMP',
      severity: 'high',
      relativePath: 'scripts/pack-preview.mjs',
      requiredReviewAction: licenseApproved
        ? 'Do not stamp MIT; approved preview license is Apache-2.0 with private:true.'
        : 'Keep preview license UNLICENSED until owner approval; do not stamp MIT/Apache-2.0.',
      blocksPublication: true,
      safeDetail: licenseApproved
        ? 'Preview pack stamps MIT instead of approved Apache-2.0'
        : 'Preview pack stamps an approved-looking license while project is unlicensed',
    });
  }

  const includeCandidates = candidates.filter((c) => c.include);
  const reviewRequiredCount =
    includeCandidates.filter((c) => c.reviewRequired).length +
    findings.filter((f) => f.blocksPublication).length;

  const status = derivePlanStatus({
    findings,
    requiredMissing: packageClosure.requiredMissing.length,
    reviewRequiredCount,
  });

  // Strip any absolute machine paths from findings (defense in depth)
  const safeFindings = findings.map((f) => ({
    ...f,
    safeDetail: f.safeDetail ? stripAbsPaths(f.safeDetail) : undefined,
  }));

  return {
    schemaVersion: '1.0.0',
    policyVersion: policy.policyVersion,
    status,
    sourceRepositoryIdentity: {
      toplevelBasename: basenameOf(repoRoot),
      head: identity.head,
      branch: identity.branch,
    },
    workingTree: summary,
    candidates,
    excludedCategories: [...excludedCategories].sort(),
    findings: safeFindings,
    packageClosure,
    licenseStatus: {
      approved: licenseApproved && licenseFilePresent && noticeFilePresent,
      preferredCandidate: policy.productIntent.preferredLicenseCandidate,
      licenseFilePresent,
      incorrectMitStampDetected: incorrectLicenseStampDetected,
    },
    publicationEligibility: 'NOT_READY_FOR_PUBLICATION',
    totals: {
      plannedIncludeCount: includeCandidates.length,
      plannedIncludeBytes: includeCandidates.reduce((n, c) => n + c.sizeBytes, 0),
      reviewRequiredCount,
    },
  };
}

function derivePlanStatus(input: {
  findings: readonly ValidationFinding[];
  requiredMissing: number;
  reviewRequiredCount: number;
}): ReleaseStatus {
  if (input.requiredMissing > 0) return 'BLOCKED';
  const critical = input.findings.some((f) => f.severity === 'critical' && f.blocksPublication);
  // License critical is expected — still PLAN_READY for export mechanism, but NOT publication
  const nonLicenseCritical = input.findings.some(
    (f) =>
      f.severity === 'critical' &&
      f.blocksPublication &&
      f.category !== 'UNAPPROVED_LICENSE' &&
      f.category !== 'INCORRECT_LICENSE_STAMP',
  );
  if (nonLicenseCritical) {
    // Sensitive findings on included files → REVIEW_REQUIRED rather than hard BLOCK for export creation
    const hasPathSafety = input.findings.some((f) =>
      ['PATH_TRAVERSAL', 'EXTERNAL_SYMLINK', 'UNSAFE_DESTINATION', 'DESTINATION_COLLISION'].includes(f.category),
    );
    if (hasPathSafety) return 'BLOCKED';
  }
  if (input.reviewRequiredCount > 0 || critical) return 'REVIEW_REQUIRED';
  return 'PLAN_READY';
}

function stripAbsPaths(value: string): string {
  return value.replace(/(?:\/(?:home|Users|tmp|var|opt|private|root)\/[^\s"'<>\\]+|\b[A-Za-z]:[\\/][^\s"'<>]+)/g, '[redacted-path]');
}

export function listIncludedPaths(plan: ExportPlan): string[] {
  return plan.candidates.filter((c) => c.include).map((c) => c.relativePath);
}
