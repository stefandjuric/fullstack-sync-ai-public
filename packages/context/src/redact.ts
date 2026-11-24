import { redactText } from '@fssync/core';

const ABSOLUTE_PATH =
  /(?:\/(?:home|Users|tmp|var|opt|private|root)\/[^\s"'<>\\]+|[A-Za-z]:[\\/][^\s"'<>]+)/g;

/** Redacts secrets and absolute machine paths in text copied onto the envelope. */
export function redactContextText(value: string): string {
  return redactText(value).replace(ABSOLUTE_PATH, '[redacted-path]');
}
