import axios from 'axios';

export async function unknownField(slug: string): Promise<void> {
  await axios.post(`/api/content/${slug}`, { slug, status: 'draft', unexpected: true });
}
