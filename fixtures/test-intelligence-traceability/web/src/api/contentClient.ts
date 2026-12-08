export async function publishContent(id: string): Promise<{ ok: boolean }> {
  const response = await fetch(`/api/content/${id}/publish`, { method: 'POST' });
  return { ok: response.ok };
}

export async function createContent(title: string): Promise<{ id: string }> {
  const response = await fetch('/api/content', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
  return response.json();
}
