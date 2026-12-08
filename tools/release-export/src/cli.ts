#!/usr/bin/env node
import console from 'node:console';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { defaultStagingDir, executeExport } from './export.ts';
import { loadPolicy, DEFAULT_POLICY_PATH } from './policy.ts';
import { buildExportPlan } from './plan.ts';
import { verifyExportStaging } from './validate.ts';

function printHelp(): void {
  console.log(`FullStack Sync AI — sanitized release export (maintainer tooling)

Usage:
  node --experimental-strip-types tools/release-export/src/cli.ts <command> [options]

Commands:
  plan     Dry-run eligibility plan (no copy)
  export   Copy approved files into ignored staging under .local/
  verify   Validate an existing staging directory

Options:
  --repo <path>       Repository root (default: cwd)
  --policy <path>     Policy JSON (default: tools/release-export/policy.v1.json)
  --staging <path>    Staging directory (default: .local/release-export/candidate)
  --json              Machine-readable stdout

This tool never publishes, never creates remotes, never adds LICENSE, and never
modifies the source working tree (except writing inside the staging directory).
`);
}

function parseArgs(argv: string[]): {
  command: string;
  repo: string;
  policy: string;
  staging: string | null;
  json: boolean;
} {
  const command = argv[0] ?? 'help';
  let repo = process.cwd();
  let policy = DEFAULT_POLICY_PATH;
  let staging: string | null = null;
  let json = false;
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') json = true;
    else if (a === '--repo') repo = path.resolve(argv[++i] ?? repo);
    else if (a === '--policy') policy = path.resolve(argv[++i] ?? policy);
    else if (a === '--staging') staging = path.resolve(argv[++i] ?? '');
    else if (a === '--help' || a === '-h') return { command: 'help', repo, policy, staging, json };
  }
  return { command, repo, policy, staging, json };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === 'help' || args.command === '--help') {
    printHelp();
    process.exit(0);
  }

  const policy = loadPolicy(args.policy);
  const staging = args.staging ?? defaultStagingDir(args.repo, policy);

  if (args.command === 'plan') {
    const plan = buildExportPlan(args.repo, policy);
    if (args.json) {
      console.log(JSON.stringify(plan, null, 2));
    } else {
      console.log(`status=${plan.status}`);
      console.log(`publicationEligibility=${plan.publicationEligibility}`);
      console.log(`include=${plan.totals.plannedIncludeCount} bytes=${plan.totals.plannedIncludeBytes}`);
      console.log(`findings=${plan.findings.length} reviewRequired=${plan.totals.reviewRequiredCount}`);
      console.log(`packageClosureMissing=${plan.packageClosure.requiredMissing.join(',') || '(none)'}`);
      console.log(`passivePresent=${plan.packageClosure.passiveImportPathPresent}`);
      console.log(`licenseApproved=${plan.licenseStatus.approved} mitStamp=${plan.licenseStatus.incorrectMitStampDetected}`);
    }
    process.exit(plan.status === 'BLOCKED' ? 2 : 0);
  }

  if (args.command === 'export') {
    const result = executeExport({
      repoRoot: args.repo,
      policy,
      stagingDir: staging,
      dryRun: false,
    });
    if (args.json) {
      console.log(
        JSON.stringify(
          {
            status: result.status,
            stagingRelativeDir: result.stagingRelativeDir,
            copiedFileCount: result.copiedFileCount,
            copiedBytes: result.copiedBytes,
            publicationEligibility: result.publicManifest.publicationEligibility,
            findingCategories: result.publicManifest.findingCategories,
            contentManifestSha256: result.publicManifest.contentManifestSha256,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(`status=${result.status}`);
      console.log(`staging=${result.stagingRelativeDir}`);
      console.log(`copied=${result.copiedFileCount} bytes=${result.copiedBytes}`);
      console.log(`publicationEligibility=${result.publicManifest.publicationEligibility}`);
      console.log(`contentManifestSha256=${result.publicManifest.contentManifestSha256}`);
      // Write plan summary beside manifests for operators
      fs.writeFileSync(
        path.join(staging, 'release-export-plan-summary.json'),
        `${JSON.stringify(
          {
            status: result.status,
            totals: result.plan.totals,
            excludedCategories: result.plan.excludedCategories,
            packageClosure: result.plan.packageClosure,
            licenseStatus: result.plan.licenseStatus,
            findingCount: result.plan.findings.length,
          },
          null,
          2,
        )}\n`,
      );
    }
    process.exit(result.status === 'BLOCKED' || result.status === 'EXPORT_VALIDATION_FAILED' ? 2 : 0);
  }

  if (args.command === 'verify') {
    const result = verifyExportStaging(staging);
    if (args.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`ok=${result.ok} status=${result.status} findings=${result.findings.length}`);
    }
    process.exit(result.ok ? 0 : 2);
  }

  console.error(`Unknown command: ${args.command}`);
  printHelp();
  process.exit(1);
}

main();
