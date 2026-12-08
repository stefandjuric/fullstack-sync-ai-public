import { redactSourceLines, redactSourcePath, redactSourceText } from '@fssync/core';

/** Redacts secrets and absolute machine paths in text copied onto the envelope. */
export function redactContextText(value: string): string {
  return redactSourceText(value);
}

/**
 * Redacts absolute machine paths and sensitive filenames (e.g. `.env`, `*.pem`, `credentials.json`)
 * in file paths emitted onto a compact envelope while keeping normal project-relative paths intact.
 */
export function redactContextPath(filePath: string): string {
  return redactSourcePath(filePath);
}

export { redactSourceLines };
