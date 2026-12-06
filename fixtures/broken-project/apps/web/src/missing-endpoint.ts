import axios from 'axios';

export async function missingEndpoint(): Promise<void> {
  await axios.get('/api/reports');
}
