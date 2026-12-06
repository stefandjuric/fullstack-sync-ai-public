import axios from 'axios';

export async function missingField(slug: string): Promise<void> {
  await axios.post(`/api/content/${slug}`, { title: 'Untitled' });
}
