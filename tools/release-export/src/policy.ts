import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReleaseExportPolicy } from './types.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_POLICY_PATH = path.resolve(here, '..', 'policy.v1.json');

export function loadPolicy(policyPath: string = DEFAULT_POLICY_PATH): ReleaseExportPolicy {
  const raw = fs.readFileSync(policyPath, 'utf8');
  const parsed = JSON.parse(raw) as ReleaseExportPolicy;
  validatePolicyShape(parsed);
  return parsed;
}

function requireArray(value: unknown, field: string): void {
  if (!Array.isArray(value)) throw new Error(`Policy field ${field} must be an array`);
}

function requireString(value: unknown, field: string): void {
  if (typeof value !== 'string' || !value) throw new Error(`Policy field ${field} must be a non-empty string`);
}

function requireNumber(value: unknown, field: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`Policy field ${field} must be a positive number`);
  }
}

export function validatePolicyShape(policy: ReleaseExportPolicy): void {
  requireString(policy.schemaVersion, 'schemaVersion');
  requireString(policy.policyVersion, 'policyVersion');
  requireArray(policy.requiredWorkspacePackages, 'requiredWorkspacePackages');
  requireArray(policy.allowedSourceDirectories, 'allowedSourceDirectories');
  requireArray(policy.allowedSyntheticFixtures, 'allowedSyntheticFixtures');
  requireArray(policy.excludedDirectories, 'excludedDirectories');
  requireArray(policy.excludedFilePatterns, 'excludedFilePatterns');
  requireNumber(policy.maxFileSizeBytes, 'maxFileSizeBytes');
  requireNumber(policy.maxExportSizeBytes, 'maxExportSizeBytes');
  if (!policy.productIntent || typeof policy.productIntent.licenseApproved !== 'boolean') {
    throw new Error('Policy productIntent.licenseApproved must be a boolean');
  }
  if (
    policy.productIntent.licenseApproved &&
    policy.productIntent.preferredLicenseCandidate !== 'Apache-2.0'
  ) {
    throw new Error('Approved license must match preferredLicenseCandidate Apache-2.0');
  }
  if (policy.productIntent.publicationEligibilityDefault !== 'NOT_READY_FOR_PUBLICATION') {
    throw new Error('Policy publicationEligibilityDefault must be NOT_READY_FOR_PUBLICATION');
  }
  for (const name of policy.requiredWorkspacePackages) {
    if (!policy.packagePathByName[name]) {
      throw new Error(`Missing packagePathByName for required package ${name}`);
    }
  }
}
