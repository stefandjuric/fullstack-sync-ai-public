import axios from 'axios';

export function generatedCall(): Promise<unknown> {
  return axios.get('/api/generated-directory');
}
