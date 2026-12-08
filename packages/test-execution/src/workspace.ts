import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contentHash } from './hash.js';
import {
  assessRelativePath,
  detectSymlinkEscape,
  isApplicationSourcePath,
  resolveInsideRoot,
} from './path-safety.js';
import type { ProposedExecutionChange, WorkspaceFileManifestEntry } from './types.js';

export class WorkspaceError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'WorkspaceError';
    this.code = code;
  }
}

export interface PreparedWorkspace {
  readonly workspaceRoot: string;
  readonly copiedFiles: readonly string[];
  readonly sourceHashes: Readonly<Record<string, string>>;
  readonly dispose: () => void;
}

export function createDisposableWorkspaceRoot(prefix = 'fssync-exec-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function prepareDisposableWorkspace(input: {
  readonly sourceRoot: string;
  readonly workspaceRoot: string;
  readonly fileManifest: readonly WorkspaceFileManifestEntry[];
  readonly proposal?: ProposedExecutionChange;
}): PreparedWorkspace {
  const sourceRoot = path.resolve(input.sourceRoot);
  const workspaceRoot = path.resolve(input.workspaceRoot);
  if (!fs.existsSync(sourceRoot)) {
    throw new WorkspaceError('SOURCE_MISSING', `sourceRoot missing: ${sourceRoot}`);
  }
  fs.mkdirSync(workspaceRoot, { recursive: true });

  const sourceHashes: Record<string, string> = {};
  const copiedFiles: string[] = [];

  for (const entry of input.fileManifest) {
    const pathCheck = assessRelativePath(entry.projectRelativePath);
    if (!pathCheck.accepted) {
      throw new WorkspaceError('UNSAFE_PATH', pathCheck.reason ?? 'Unsafe path');
    }
    const srcResolved = resolveInsideRoot(sourceRoot, entry.projectRelativePath);
    if (!srcResolved.ok) {
      throw new WorkspaceError('UNSAFE_PATH', srcResolved.reason);
    }
    if (fs.lstatSync(srcResolved.absolute).isSymbolicLink()) {
      const escape = detectSymlinkEscape(srcResolved.absolute, [sourceRoot]);
      if (escape.escaped) {
        throw new WorkspaceError('SYMLINK_ESCAPE', escape.reason ?? 'Symlink escape');
      }
    }
    const content = fs.readFileSync(srcResolved.absolute, 'utf8');
    const hash = contentHash(content);
    if (hash !== entry.contentHash) {
      throw new WorkspaceError(
        'HASH_MISMATCH',
        `Source hash mismatch for ${entry.projectRelativePath}: expected ${entry.contentHash}, got ${hash}`,
      );
    }
    sourceHashes[entry.projectRelativePath] = hash;

    const destResolved = resolveInsideRoot(workspaceRoot, entry.projectRelativePath);
    if (!destResolved.ok) {
      throw new WorkspaceError('UNSAFE_PATH', destResolved.reason);
    }
    fs.mkdirSync(path.dirname(destResolved.absolute), { recursive: true });
    // Copy bytes — never hardlink mutable files
    fs.writeFileSync(destResolved.absolute, content, 'utf8');
    copiedFiles.push(entry.projectRelativePath);
  }

  if (input.proposal) {
    applyProposalInWorkspace({
      workspaceRoot,
      proposal: input.proposal,
      sourceHashes,
    });
  }

  return {
    workspaceRoot,
    copiedFiles,
    sourceHashes,
    dispose: () => {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    },
  };
}

export function applyProposalInWorkspace(input: {
  readonly workspaceRoot: string;
  readonly proposal: ProposedExecutionChange;
  readonly sourceHashes: Readonly<Record<string, string>>;
}): void {
  const { proposal } = input;
  if (proposal.modifiesApplicationSource || isApplicationSourcePath(proposal.projectRelativePath)) {
    throw new WorkspaceError(
      'APPLICATION_SOURCE_MODIFICATION',
      'Proposal attempts to modify application source — rejected',
    );
  }
  const pathCheck = assessRelativePath(proposal.projectRelativePath);
  if (!pathCheck.accepted) {
    throw new WorkspaceError('UNSAFE_PATH', pathCheck.reason ?? 'Unsafe proposal path');
  }
  if (contentHash(proposal.proposedContent) !== proposal.contentHash) {
    throw new WorkspaceError('STALE_PROPOSAL', 'Proposal content hash mismatch');
  }

  const dest = resolveInsideRoot(input.workspaceRoot, proposal.projectRelativePath);
  if (!dest.ok) {
    throw new WorkspaceError('UNSAFE_PATH', dest.reason);
  }

  if (proposal.operation === 'CREATE_FILE') {
    if (fs.existsSync(dest.absolute)) {
      throw new WorkspaceError('FILE_EXISTS', 'CREATE_FILE target already exists');
    }
    fs.mkdirSync(path.dirname(dest.absolute), { recursive: true });
    fs.writeFileSync(dest.absolute, proposal.proposedContent, 'utf8');
    return;
  }

  if (proposal.operation === 'REPLACE_FILE' || proposal.operation === 'APPEND_FRAGMENT') {
    if (!fs.existsSync(dest.absolute)) {
      throw new WorkspaceError('BASE_MISSING', 'Base file missing for proposal apply');
    }
    const existing = fs.readFileSync(dest.absolute, 'utf8');
    const existingHash = contentHash(existing);
    if (proposal.baseFileHash && proposal.baseFileHash !== existingHash) {
      throw new WorkspaceError('STALE_BASE', 'Base file hash mismatch before applying proposal');
    }
    if (proposal.operation === 'REPLACE_FILE') {
      fs.writeFileSync(dest.absolute, proposal.proposedContent, 'utf8');
    } else {
      fs.writeFileSync(dest.absolute, `${existing}${proposal.proposedContent}`, 'utf8');
    }
  }
}

export function verifyOriginalSourceIntegrity(input: {
  readonly sourceRoot: string;
  readonly sourceHashes: Readonly<Record<string, string>>;
}): boolean {
  for (const [rel, expected] of Object.entries(input.sourceHashes)) {
    const resolved = resolveInsideRoot(input.sourceRoot, rel);
    if (!resolved.ok) return false;
    const actual = contentHash(fs.readFileSync(resolved.absolute, 'utf8'));
    if (actual !== expected) return false;
  }
  return true;
}

export function buildManifestFromDirectory(
  sourceRoot: string,
  relativePaths: readonly string[],
): WorkspaceFileManifestEntry[] {
  const root = path.resolve(sourceRoot);
  return relativePaths.map((rel) => {
    const resolved = resolveInsideRoot(root, rel);
    if (!resolved.ok) {
      throw new WorkspaceError('UNSAFE_PATH', resolved.reason);
    }
    const content = fs.readFileSync(resolved.absolute, 'utf8');
    const role: WorkspaceFileManifestEntry['role'] = rel.includes('test')
      ? 'test'
      : rel.endsWith('.ts') || rel.endsWith('.cs')
        ? 'source'
        : 'other';
    return {
      projectRelativePath: rel,
      contentHash: contentHash(content),
      role,
    };
  });
}
