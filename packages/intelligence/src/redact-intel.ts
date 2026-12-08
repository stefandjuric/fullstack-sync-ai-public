import { redactSourcePath, redactText } from '@fssync/core';
import type { ImportLimits } from './limits.js';

export function redactUntrustedMessage(
  message: string,
  limits: ImportLimits,
): { readonly text: string; readonly redacted: boolean } {
  const clipped =
    message.length > limits.maxStringLength
      ? `${message.slice(0, limits.maxStringLength)}…`
      : message;
  const redactedText = redactText(clipped);
  const withoutAbs = redactedText.replace(/(?:\/(?:[^\s/]+\/)+[^\s]+)/g, (m) =>
    m.includes('/') ? redactSourcePath(m) : m,
  );
  return {
    text: withoutAbs,
    redacted: withoutAbs !== message || message.length > limits.maxStringLength,
  };
}

export function truncateForProjection(message: string, maxLen: number): string {
  const redacted = redactText(message);
  if (redacted.length <= maxLen) return redacted;
  return `${redacted.slice(0, Math.max(0, maxLen - 1))}…`;
}
