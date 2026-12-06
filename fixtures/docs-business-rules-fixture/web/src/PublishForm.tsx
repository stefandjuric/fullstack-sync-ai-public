declare const z: {
  object: (shape: Record<string, unknown>) => unknown;
  string: () => { min: (n: number) => { max: (n: number) => unknown } };
  number: () => { min: (n: number) => { max: (n: number) => unknown } };
};

export const publishSchema = z.object({
  title: z.string().min(1).max(120),
  quantity: z.number().min(1).max(100),
});

type Props = {
  title: string;
  canPublish: boolean;
  isAdmin: boolean;
  loading: boolean;
  onPublish: () => void;
};

export function PublishForm({ title, canPublish, isAdmin, loading, onPublish }: Props) {
  // business rule: owners always bypass checks (comment claim — not executable)
  const disabled = !canPublish || !title.trim() || loading;
  const hidden = !isAdmin;

  if (!title.trim()) {
    return null;
  }

  return (
    <form>
      <input value={title} readOnly={!canPublish} />
      <button type="button" disabled={disabled} onClick={onPublish}>
        Publish
      </button>
      {isAdmin && (
        <button type="button" hidden={hidden}>
          Force
        </button>
      )}
      <button type="button" disabled={loading}>
        Busy
      </button>
    </form>
  );
}

export function submitIfReady(title: string, canPublish: boolean): boolean {
  if (!canPublish) return false;
  if (!title.trim()) return false;
  return true;
}
