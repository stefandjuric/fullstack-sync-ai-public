type Props = { canPublish: boolean; title: string };

export function PublishForm({ canPublish, title }: Props) {
  const disabled = !canPublish || !title.trim();
  return <button disabled={disabled}>Publish</button>;
}
