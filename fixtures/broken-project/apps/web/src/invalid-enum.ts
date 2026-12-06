import axios from 'axios';

export async function invalidEnum(slug: string): Promise<void> {
  await axios.post(`/api/content/${slug}`, { slug, status: 'archived' });
}
