import fs from 'node:fs';
import path from 'node:path';
import { sha256File } from './hash.ts';
import { normalizeRelative } from './paths.ts';
import type { InternalExportManifest, PublicExportManifest, ValidationFinding } from './types.ts';

export interface VerifyResult {
  readonly ok: boolean;
  readonly status: 'EXPORT_CREATED' | 'EXPORT_VALIDATION_FAILED' | 'NOT_READY_FOR_PUBLICATION' | 'BLOCKED';
  readonly findings: readonly ValidationFinding[];
}

export function verifyExportStaging(stagingDir: string): VerifyResult {
  const findings: ValidationFinding[] = [];
  const abs = path.resolve(stagingDir);
  if (!fs.existsSync(abs)) {
    return {
      ok: false,
      status: 'EXPORT_VALIDATION_FAILED',
      findings: [
        {
          category: 'POLICY_VIOLATION',
          severity: 'critical',
          requiredReviewAction: 'Run export before verify.',
          blocksPublication: true,
          safeDetail: 'Staging directory missing',
        },
      ],
    };
  }

  const publicPath = path.join(abs, 'release-export-manifest.public.json');
  const internalPath = path.join(abs, 'release-export-manifest.internal.json');
  if (!fs.existsSync(publicPath) || !fs.existsSync(internalPath)) {
    findings.push({
      category: 'POLICY_VIOLATION',
      severity: 'critical',
      requiredReviewAction: 'Manifests missing from staging.',
      blocksPublication: true,
      safeDetail: 'Missing public/internal manifests',
    });
    return { ok: false, status: 'EXPORT_VALIDATION_FAILED', findings };
  }

  const publicManifest = JSON.parse(fs.readFileSync(publicPath, 'utf8')) as PublicExportManifest;
  const internalManifest = JSON.parse(fs.readFileSync(internalPath, 'utf8')) as InternalExportManifest;

  // No .git in staging
  if (fs.existsSync(path.join(abs, '.git'))) {
    findings.push({
      category: 'GIT_HISTORY',
      severity: 'critical',
      requiredReviewAction: 'Remove .git from staging.',
      blocksPublication: true,
      safeDetail: '.git present in staging',
    });
  }

  // No .local snapshots nested oddly
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = normalizeRelative(path.relative(abs, full));
      if (entry.name === '.git') {
        findings.push({
          category: 'GIT_HISTORY',
          severity: 'critical',
          relativePath: rel,
          requiredReviewAction: 'Remove git metadata.',
          blocksPublication: true,
        });
      }
      if (/synprivx|synprivy/i.test(rel)) {
        findings.push({
          category: 'PRIVATE_PROJECT_MATERIAL',
          severity: 'critical',
          relativePath: rel,
          requiredReviewAction: 'Remove private project material from staging.',
          blocksPublication: true,
        });
      }
      if (entry.isDirectory()) walk(full);
    }
  };
  walk(abs);

  for (const file of publicManifest.files) {
    const target = path.join(abs, file.path);
    if (!fs.existsSync(target)) {
      findings.push({
        category: 'POLICY_VIOLATION',
        severity: 'critical',
        relativePath: file.path,
        requiredReviewAction: 'Manifest path missing from staging.',
        blocksPublication: true,
      });
      continue;
    }
    const hash = sha256File(target);
    if (hash !== file.sha256) {
      findings.push({
        category: 'POLICY_VIOLATION',
        severity: 'critical',
        relativePath: file.path,
        requiredReviewAction: 'Content hash mismatch.',
        blocksPublication: true,
        safeDetail: 'sha256 mismatch',
      });
    }
  }

  // Public manifest must not embed absolute developer paths
  const publicRaw = fs.readFileSync(publicPath, 'utf8');
  if (/\/home\/|\/Users\//.test(publicRaw)) {
    findings.push({
      category: 'PRIVATE_METADATA_IN_PUBLIC_MANIFEST',
      severity: 'critical',
      relativePath: 'release-export-manifest.public.json',
      requiredReviewAction: 'Strip private absolute paths from public manifest.',
      blocksPublication: true,
      safeDetail: 'Absolute path pattern in public manifest',
    });
  }

  if (publicManifest.publicationEligibility !== 'NOT_READY_FOR_PUBLICATION') {
    findings.push({
      category: 'UNAPPROVED_LICENSE',
      severity: 'critical',
      requiredReviewAction: 'Never mark publication-ready without license approval.',
      blocksPublication: true,
    });
  }

  if (!publicManifest.passiveDependencyPresent) {
    findings.push({
      category: 'PASSIVE_DEPENDENCY_OMISSION_RISK',
      severity: 'critical',
      requiredReviewAction: 'Passive execution-report dependency must be present.',
      blocksPublication: true,
    });
  }

  void internalManifest;

  const critical = findings.some((f) => f.severity === 'critical');
  return {
    ok: !critical,
    status: critical ? 'EXPORT_VALIDATION_FAILED' : 'NOT_READY_FOR_PUBLICATION',
    findings,
  };
}
