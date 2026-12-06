function buildUrl(id: string): string {
  return id.toUpperCase();
}

export async function unresolved(): Promise<void> {
  await fetch(buildUrl('missing'));
}
