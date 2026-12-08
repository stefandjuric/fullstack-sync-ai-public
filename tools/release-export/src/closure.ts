import fs from 'node:fs';
import path from 'node:path';
import type { PackageClosureAssessment, ReleaseExportPolicy } from './types.ts';
import { normalizeRelative } from './paths.ts';

export function assessPackageClosure(
  repoRoot: string,
  policy: ReleaseExportPolicy,
  includedRelativePaths: ReadonlySet<string>,
): PackageClosureAssessment {
  const requiredPresent: string[] = [];
  const requiredMissing: string[] = [];
  const optionalPresent: string[] = [];
  const optionalMissing: string[] = [];
  const packagingBlockers: string[] = [];

  for (const name of policy.requiredWorkspacePackages) {
    const pkgPath = policy.packagePathByName[name];
    if (!pkgPath) {
      requiredMissing.push(name);
      continue;
    }
    const manifestRel = normalizeRelative(path.posix.join(pkgPath, 'package.json'));
    const abs = path.join(repoRoot, manifestRel);
    const included = includedRelativePaths.has(manifestRel) || fs.existsSync(abs);
    if (included && fs.existsSync(abs)) {
      requiredPresent.push(name);
    } else {
      requiredMissing.push(name);
    }
  }

  for (const name of policy.optionalWorkspacePackages) {
    const pkgPath = policy.packagePathByName[name];
    if (!pkgPath) {
      optionalMissing.push(name);
      continue;
    }
    const manifestRel = normalizeRelative(path.posix.join(pkgPath, 'package.json'));
    if (fs.existsSync(path.join(repoRoot, manifestRel))) optionalPresent.push(name);
    else optionalMissing.push(name);
  }

  const passivePath = path.join(
    repoRoot,
    policy.packagePathByName['@fssync/test-execution'] ?? 'packages/test-execution',
    'src',
    'passive.ts',
  );
  const passiveImportPathPresent = fs.existsSync(passivePath);
  if (!passiveImportPathPresent) {
    packagingBlockers.push('Missing @fssync/test-execution/passive source entry');
  }

  // Detect stale pack:preview omissions / unapproved license stamps
  const packPreview = path.join(repoRoot, 'scripts/pack-preview.mjs');
  if (fs.existsSync(packPreview)) {
    const text = fs.readFileSync(packPreview, 'utf8');
    const missingInPack = ['@fssync/docs', '@fssync/test-intelligence', '@fssync/test-execution'].filter(
      (pkg) => !text.includes(pkg),
    );
    if (missingInPack.length > 0) {
      packagingBlockers.push(
        `scripts/pack-preview.mjs omits required packages for MCP: ${missingInPack.join(', ')}`,
      );
    }
    const licenseApproved = policy.productIntent.licenseApproved === true;
    if (/license:\s*['"]MIT['"]/.test(text)) {
      packagingBlockers.push('scripts/pack-preview.mjs must not stamp MIT');
    }
    if (licenseApproved) {
      if (!/license:\s*['"]Apache-2\.0['"]/.test(text)) {
        packagingBlockers.push(
          'scripts/pack-preview.mjs must stamp Apache-2.0 after owner Decision A',
        );
      }
      if (!/private:\s*true/.test(text)) {
        packagingBlockers.push('scripts/pack-preview.mjs must keep private: true');
      }
    } else {
      if (/license:\s*['"]Apache-2\.0['"]/.test(text)) {
        packagingBlockers.push(
          'scripts/pack-preview.mjs stamps Apache-2.0 while project license remains unapproved',
        );
      }
      if (!/license:\s*['"]UNLICENSED['"]/.test(text) && !/licenseApproved:\s*false/.test(text)) {
        packagingBlockers.push(
          'scripts/pack-preview.mjs must declare license UNLICENSED (or equivalent) until owner approval',
        );
      }
    }
    if (!text.includes('passive')) {
      packagingBlockers.push('scripts/pack-preview.mjs must include @fssync/test-execution/passive mapping');
    }
  } else {
    packagingBlockers.push('scripts/pack-preview.mjs missing');
  }

  // Historical note retained for docs; only surface as blocker when detection still fails.
  if (packagingBlockers.length > 0 && policy.passiveExecutionNotes.f11_5PackagingBlocker) {
    // Prefer concrete detection messages over the frozen historical summary when both apply.
  }

  return {
    requiredPresent,
    requiredMissing,
    optionalPresent,
    optionalMissing,
    passiveImportPathPresent,
    packagingBlockersForF11_5: [...new Set(packagingBlockers)],
  };
}

export function readWorkspacePackageNames(repoRoot: string, policy: ReleaseExportPolicy): string[] {
  const names: string[] = [];
  for (const [name, rel] of Object.entries(policy.packagePathByName)) {
    const manifest = path.join(repoRoot, rel, 'package.json');
    if (!fs.existsSync(manifest)) continue;
    try {
      const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8')) as { name?: string };
      if (pkg.name) names.push(pkg.name);
      else names.push(name);
    } catch {
      names.push(name);
    }
  }
  return names;
}
