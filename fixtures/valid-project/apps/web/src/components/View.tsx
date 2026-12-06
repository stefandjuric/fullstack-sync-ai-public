import axios from 'axios';
import type { User } from '../types.js';

export function UserLoader() {
  void axios.get<User[]>('/api/users');
  return <span>users</span>;
}
