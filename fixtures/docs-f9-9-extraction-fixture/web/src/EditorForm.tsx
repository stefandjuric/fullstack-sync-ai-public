declare const z: {
  object: (shape: Record<string, unknown>) => unknown;
  string: () => {
    min: (n: number, msg?: string) => {
      max: (n: number, msg?: string) => unknown;
      email: () => unknown;
      trim: () => { email: () => unknown };
      refine: (fn: (v: string) => boolean, msg?: string) => unknown;
    };
    trim: () => { email: () => unknown };
    email: () => unknown;
    refine: (fn: (v: string) => boolean, msg?: string) => unknown;
  };
};

export const editorSchema = z.object({
  title: z.string().min(3, 'too short').max(80, 'too long'),
  email: z.string().trim().email(),
  homepageUrl: z.string().refine((v) => /^https?:\/\//.test(v), 'http(s) only'),
});

function isAdmin(user: { role?: string } | null): boolean {
  return user?.role === 'admin';
}

type Props = {
  user: { role?: string } | null;
  loading: boolean;
  onSave: () => void;
};

export function EditorForm({ user, loading, onSave }: Props) {
  // business rule: owners always bypass checks (comment claim — not executable)
  const admin = isAdmin(user);
  const actions = editorialActions({ isAdmin: admin });
  // Negatives: trivial literal must not become an authorization observation.
  const _ignored = { isAdmin: true as const };

  return (
    <form>
      <button type="button" disabled={loading} onClick={onSave}>
        Save
      </button>
      {admin && actions.publish ? (
        <button type="button" onClick={onSave}>
          Publish
        </button>
      ) : null}
    </form>
  );
}

function editorialActions(input: { isAdmin: boolean }): { publish: boolean } {
  return { publish: input.isAdmin };
}
