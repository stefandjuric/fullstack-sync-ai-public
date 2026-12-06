export interface Content {
  id: string;
  slug: string;
  status: 'draft' | 'published';
  title: string | null;
}

export interface User {
  id: string;
  name: string;
}
