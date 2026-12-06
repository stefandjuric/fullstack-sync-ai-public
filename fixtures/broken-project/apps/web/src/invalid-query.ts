export async function invalidQuery(): Promise<void> {
  await fetch('/api/users?role=owner');
}
