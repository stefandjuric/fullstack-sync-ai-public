import axios from 'axios';

export async function ignored(): Promise<void> {
  await axios.get('/api/this-would-be-a-false-positive');
}
