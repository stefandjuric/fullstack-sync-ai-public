/** Frontend validation under test — direct function invocation subject. */
export function validateTitle(title: string): boolean {
  return title.trim().length >= 3;
}

/** Imported by a negative-control test but never invoked. */
export function unusedImportedHelper(value: string): string {
  return value;
}

/** Ambiguous unqualified name pair (same display name in different modules). */
export function formatLabel(value: string): string {
  return `title:${value}`;
}
