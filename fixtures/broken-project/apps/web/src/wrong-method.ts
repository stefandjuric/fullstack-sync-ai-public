import axios from 'axios';

export async function wrongMethod(slug: string): Promise<void> {
  await axios.delete(`/api/content/${slug}`);
}
