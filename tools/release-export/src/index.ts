export { loadPolicy, DEFAULT_POLICY_PATH, validatePolicyShape } from './policy.ts';
export { buildExportPlan, listIncludedPaths } from './plan.ts';
export { executeExport, defaultStagingDir } from './export.ts';
export { verifyExportStaging } from './validate.ts';
export { classifyPath } from './classify.ts';
export { scanSensitiveContent } from './sensitive.ts';
export { assessPackageClosure } from './closure.ts';
export { sha256JsonCanonical, stableStringify } from './hash.ts';
export {
  assertRelativeSafe,
  resolveInsideRoot,
  detectSymlinkEscape,
  hasCaseInsensitiveCollision,
  normalizeRelative,
} from './paths.ts';
export { sourceIntegrityFingerprint, collectProvenanceMap, readGitIdentity } from './provenance.ts';
export type * from './types.ts';
