/** Shared validation helper — must not merge unrelated features. */
export function isNonEmpty(value: string): boolean {
  return value.trim().length > 0;
}

export function clampQuantity(n: number): number {
  if (n < 1) return 1;
  if (n > 100) return 100;
  return n;
}
