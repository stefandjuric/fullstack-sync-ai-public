export interface Book {
  id: string;
  title: string;
}

export async function loadBooks(): Promise<Book[]> {
  const response = await fetch('/api/books');
  return response.json() as Promise<Book[]>;
}

export async function createBook(title: string, author: string): Promise<void> {
  await fetch('/api/books', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, author }),
  });
}

export function BooksPage() {
  void loadBooks();
  void createBook('Clean Contracts', 'Ada');
  return null;
}
