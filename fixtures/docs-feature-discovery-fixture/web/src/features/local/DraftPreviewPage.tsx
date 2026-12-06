/** Frontend-only capability — no API call. */
export function DraftPreviewPage({ draft }: { draft: string }) {
  if (!draft.trim()) {
    return null;
  }

  return <div>{draft}</div>;
}
