/**
 * Ambiguous multi-operation page: reaches both create and publish.
 * Must not force a single merged feature identity.
 */
export function AmbiguousDashboardPage({ id }: { id: string }) {
  async function loadBoth() {
    await fetch('/api/admin/content', {
      method: 'POST',
      body: JSON.stringify({ title: 'x', body: '' }),
    });
    await fetch(`/api/admin/content/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify({ title: 'x' }),
    });
  }

  // Unsupported dynamic relationship — path not statically resolvable
  async function dynamicUnsupported(action: string) {
    await fetch(`/api/admin/content/${id}/${action}`, { method: 'POST' });
  }

  return (
    <div>
      <button type="button" onClick={loadBoth}>
        Mixed
      </button>
      <button type="button" onClick={() => void dynamicUnsupported('mystery')}>
        Dynamic
      </button>
    </div>
  );
}
