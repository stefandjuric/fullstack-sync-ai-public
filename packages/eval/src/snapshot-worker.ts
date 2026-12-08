import fs from 'node:fs';
import path from 'node:path';
import { buildProjectDependencyGraph, loadConfig } from '@fssync/core';
import { parseOpenApi } from '@fssync/openapi';
import {
  assessCodingAgentAvailability,
  captureEligibleFrontendManifest,
  captureScannerRepoProvenance,
  captureTargetGitState,
  detectPnpmVersion,
  hashFileIfExists,
  inspectHistoricalProvenanceFile,
  type FinalizeWorkerInput,
  type FinalizeWorkerPayload,
  type SetupWorkerPayload,
} from './mcp-benchmark.js';
import { contractToTaskOperations } from './runner.js';
import { snapshotUnitSet } from './units.js';

function runSetup(projectRoot: string, configPath: string): SetupWorkerPayload {
  const resolvedRoot = path.resolve(projectRoot);
  const resolvedConfig = path.resolve(resolvedRoot, configPath);

  const targetGitBefore = captureTargetGitState(resolvedRoot);
  const historicalProvenanceFile = inspectHistoricalProvenanceFile(resolvedRoot);
  const configSha256Before = hashFileIfExists(resolvedConfig);
  const config = loadConfig(resolvedConfig);
  const openapiPath = path.resolve(resolvedRoot, config.backend.openapi);
  const openapiSha256Before = hashFileIfExists(openapiPath);
  const contract = parseOpenApi(fs.readFileSync(openapiPath, 'utf8'));
  const operations = contractToTaskOperations(contract);
  const tsconfigPath = config.frontend.tsconfig
    ? path.resolve(resolvedRoot, config.frontend.tsconfig)
    : path.resolve(resolvedRoot, config.frontend.root, 'tsconfig.json');
  const tsconfigSha256Before = hashFileIfExists(tsconfigPath);
  const frontendBefore = captureEligibleFrontendManifest(resolvedRoot, config);
  const snapshot = buildProjectDependencyGraph({ projectRoot: resolvedRoot, config });
  const snapshotUnits = [...snapshotUnitSet(snapshot, operations)];

  return {
    targetGitBefore,
    historicalProvenanceFile,
    configPathRel: path.relative(resolvedRoot, resolvedConfig).split(path.sep).join('/'),
    configSha256Before,
    openapiPathRel: path.relative(resolvedRoot, openapiPath).split(path.sep).join('/'),
    openapiSha256Before,
    openapiOperationCount: contract.operations.length,
    tsconfigPathRel: path.relative(resolvedRoot, tsconfigPath).split(path.sep).join('/'),
    tsconfigSha256Before,
    frontendRoot: config.frontend.root,
    frontendBefore,
    snapshotUnits,
    globalDiagnosticCount: snapshot.diagnostics.length,
  };
}

function runFinalize(input: FinalizeWorkerInput): FinalizeWorkerPayload {
  const resolvedRoot = path.resolve(input.projectRoot);
  const resolvedConfig = path.resolve(resolvedRoot, input.configPath);

  const targetGitAfter = captureTargetGitState(resolvedRoot);
  const configSha256After = hashFileIfExists(resolvedConfig);
  let openapiSha256After: string | null = null;
  let tsconfigSha256After: string | null = null;
  let frontendAfter: {
    fingerprint: string;
    manifest: Record<string, string>;
    fileCount: number;
  } = { fingerprint: '', manifest: {}, fileCount: 0 };

  try {
    const config = loadConfig(resolvedConfig);
    const openapiPath = path.resolve(resolvedRoot, config.backend.openapi);
    openapiSha256After = hashFileIfExists(openapiPath);
    const tsconfigPath = config.frontend.tsconfig
      ? path.resolve(resolvedRoot, config.frontend.tsconfig)
      : path.resolve(resolvedRoot, config.frontend.root, 'tsconfig.json');
    tsconfigSha256After = hashFileIfExists(tsconfigPath);
    frontendAfter = captureEligibleFrontendManifest(resolvedRoot, config);
  } catch {
    // Config or frontend root may have been removed or corrupted during the run; leave null/empty so drift is recorded.
  }

  const referencedTargetFiles: Record<string, string | null> = {};
  for (const relFile of input.referencedFiles) {
    referencedTargetFiles[relFile] =
      input.frontendBeforeManifest[relFile] ?? hashFileIfExists(path.resolve(resolvedRoot, relFile));
  }

  const scannerRepo = captureScannerRepoProvenance(input.scannerRepoDir, input.serverEntry);
  const pnpmVersion = detectPnpmVersion();
  const mcpServerEntrySha256 = hashFileIfExists(input.serverEntry);
  const codingAgentAssessment = assessCodingAgentAvailability(resolvedRoot);

  return {
    targetGitAfter,
    configSha256After,
    openapiSha256After,
    tsconfigSha256After,
    frontendAfter,
    referencedTargetFiles,
    scannerRepo,
    pnpmVersion,
    mcpServerEntrySha256,
    codingAgentAssessment,
  };
}

function main(): void {
  const mode = process.argv[2];
  if (mode === 'setup') {
    const projectRoot = process.argv[3];
    const configPath = process.argv[4];
    if (!projectRoot || !configPath) {
      process.stderr.write('Usage: snapshot-worker setup <projectRoot> <configPath>\n');
      process.exit(2);
    }
    process.stdout.write(`${JSON.stringify(runSetup(projectRoot, configPath))}\n`);
    return;
  }

  if (mode === 'finalize') {
    const rawStdin = fs.readFileSync(0, 'utf8');
    const input = JSON.parse(rawStdin) as FinalizeWorkerInput;
    process.stdout.write(`${JSON.stringify(runFinalize(input))}\n`);
    return;
  }

  process.stderr.write('Usage: snapshot-worker <setup|finalize> [...args]\n');
  process.exit(2);
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
