import fs from 'node:fs';
import path from 'node:path';
import {
  loadDocumentationArtifactFile,
  serializeDocumentationArtifact,
  writeDocumentationArtifactFile,
} from '../persist.js';
import { validateDocumentationArtifact } from '../validate.js';
import type { DocumentationArtifact } from '../types.js';

export class DocumentationUpdatePersistenceError extends Error {
  override readonly name = 'DocumentationUpdatePersistenceError';
  constructor(message: string) {
    super(message);
  }
}

export interface PersistDocumentationUpdateOptions {
  readonly artifactPath: string;
  readonly artifact: DocumentationArtifact;
  /** Concurrency token: on-disk revision must match when the file exists. */
  readonly expectedBaseRevision: number;
  readonly rootDir?: string;
  /** Optional backup of the previous valid artifact before replace. */
  readonly backupPath?: string;
}

/**
 * Validate → optional backup → atomic replace.
 * Failed updates must not destroy the previous valid revision.
 * Concurrent writers with a stale expectedBaseRevision are rejected.
 */
export function persistDocumentationUpdate(
  options: PersistDocumentationUpdateOptions,
): void {
  validateDocumentationArtifact(options.artifact);

  const absolute = path.resolve(options.artifactPath);
  if (options.rootDir) {
    const root = path.resolve(options.rootDir);
    if (absolute !== root && !absolute.startsWith(root + path.sep)) {
      throw new DocumentationUpdatePersistenceError(
        `Refusing to write documentation outside rootDir: ${absolute}`,
      );
    }
  }

  if (fs.existsSync(absolute)) {
    let existing: DocumentationArtifact;
    try {
      existing = loadDocumentationArtifactFile(absolute, { rootDir: options.rootDir });
    } catch (error) {
      throw new DocumentationUpdatePersistenceError(
        `Existing documentation artifact is unreadable; refusing to overwrite. ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    if (existing.snapshot.documentationRevision !== options.expectedBaseRevision) {
      throw new DocumentationUpdatePersistenceError(
        `Stale base revision: expected ${options.expectedBaseRevision}, on-disk is ${existing.snapshot.documentationRevision}.`,
      );
    }
    if (options.backupPath) {
      const backupAbs = path.resolve(options.backupPath);
      writeDocumentationArtifactFile(backupAbs, existing, { rootDir: options.rootDir });
    }
  } else if (options.expectedBaseRevision !== 0 && options.expectedBaseRevision !== 1) {
    // Allow first write when expected base matches empty/new docs at revision 0 or 1
    // If caller expects a prior revision but file missing, reject.
    throw new DocumentationUpdatePersistenceError(
      `Expected base revision ${options.expectedBaseRevision} but documentation file does not exist.`,
    );
  }

  // Atomic write via existing helper (temp + rename). If this throws, previous file remains.
  writeDocumentationArtifactFile(absolute, options.artifact, { rootDir: options.rootDir });
}

/**
 * Simulate an interrupted update: write temp payload then abort before rename.
 * Used by tests to prove the previous revision remains recoverable.
 */
export function writeInterruptedUpdateTemp(options: {
  readonly artifactPath: string;
  readonly partialPayload: string;
}): string {
  const dir = path.dirname(path.resolve(options.artifactPath));
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-docs-interrupted-${process.pid}-${Date.now()}.tmp`,
  );
  fs.writeFileSync(tmp, options.partialPayload, { encoding: 'utf8', mode: 0o600 });
  return tmp;
}

export function assertArtifactUnchanged(filePath: string, expectedSerialized: string): void {
  const raw = fs.readFileSync(filePath, 'utf8');
  if (raw !== expectedSerialized) {
    throw new Error('Documentation artifact changed unexpectedly.');
  }
}

export { serializeDocumentationArtifact };
