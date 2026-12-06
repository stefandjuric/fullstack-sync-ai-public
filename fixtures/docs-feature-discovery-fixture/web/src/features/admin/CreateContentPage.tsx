import { isNonEmpty } from '../../shared/validationHelper';

type Props = {
  title: string;
  canCreate: boolean;
  isAdmin: boolean;
  loading: boolean;
};

export function CreateContentPage({ title, canCreate, isAdmin, loading }: Props) {
  const disabled = !canCreate || !isNonEmpty(title) || loading;

  async function handleCreate() {
    if (!canCreate) return;
    if (!isNonEmpty(title)) return;
    await fetch('/api/admin/content', {
      method: 'POST',
      body: JSON.stringify({ title, body: '' }),
    });
  }

  if (!isAdmin) {
    return null;
  }

  return (
    <form>
      <button type="button" disabled={disabled} onClick={handleCreate}>
        Create
      </button>
      <button type="button" disabled={loading}>
        Busy
      </button>
    </form>
  );
}
