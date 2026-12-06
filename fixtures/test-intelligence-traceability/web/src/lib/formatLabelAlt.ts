/** Second export with the same unqualified name — ambiguity control. */
export function formatLabel(value: string): string {
  return `alt:${value}`;
}
