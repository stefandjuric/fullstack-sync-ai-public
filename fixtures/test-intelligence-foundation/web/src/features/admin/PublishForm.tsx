import { useState } from 'react';

/** Synthetic component for F10.1 foundation fixture — not executed by scanners. */
export function PublishForm(props: { readonly contentId: string }) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit() {
    if (!title.trim()) {
      setError('Title required');
      return;
    }
    await fetch(`/api/admin/content/${props.contentId}/publish`, { method: 'POST' });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit();
      }}
    >
      <input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit">Publish</button>
    </form>
  );
}
