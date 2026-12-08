export function PublishButton(props: { disabled?: boolean; label?: string }) {
  return <button type="button" disabled={Boolean(props.disabled)}>{props.label ?? 'Publish'}</button>;
}

export function CreateContentForm(props: { title: string }) {
  return <form aria-label="create-content"><input defaultValue={props.title} /></form>;
}
