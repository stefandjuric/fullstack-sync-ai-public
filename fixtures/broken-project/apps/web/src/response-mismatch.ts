import axios from 'axios';

interface ContentWrong {
  id: number;
  slug: string;
  status: 'draft' | 'published';
}

export async function mismatch(slug: string): Promise<void> {
  await axios.get<ContentWrong>(`/api/content/${slug}`);
}
