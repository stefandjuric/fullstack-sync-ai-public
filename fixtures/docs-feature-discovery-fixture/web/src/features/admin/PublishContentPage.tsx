import { isNonEmpty } from '../../shared/validationHelper';

type Props = {
  id: string;
  title: string;
  canPublish: boolean;
  isAdmin: boolean;
  loading: boolean;
};

export function PublishContentPage({ id, title, canPublish, isAdmin, loading }: Props) {
  const disabled = !canPublish || !isNonEmpty(title) || loading;
  const hidden = !isAdmin;

  async function handlePublish() {
    if (!canPublish) return;
    if (!isNonEmpty(title)) return;
    await fetch(`/api/admin/content/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify({ title }),
    });
  }

  // business rule: publishers always bypass ownership (comment claim — unsupported)
  if (!title.trim()) {
    return null;
  }

  return (
    <form>
      <button type="button" disabled={disabled} onClick={handlePublish} hidden={hidden}>
        Publish
      </button>
      <button type="button" disabled={loading}>
        Busy
      </button>
    </form>
  );
}
