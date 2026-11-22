import axios from 'axios';
import { CONTENT_COLLECTION } from './routes.js';
import type { Content, User } from './types.js';

const API_ROOT = '/api';

const client = axios.create({
  baseURL: API_ROOT,
});

export async function loadContent(slug: string): Promise<Content> {
  const response = await axios.get<Content>(`${API_ROOT}/content/${slug}`);
  return response.data;
}

export async function loadContentFromConstant(slug: string): Promise<Content> {
  const response = await axios.get<Content>(CONTENT_COLLECTION + '/' + slug);
  return response.data;
}

export async function createContent(slug: string): Promise<Content> {
  const response = await axios.post<Content>(`${API_ROOT}/content/${slug}`, {
    slug,
    status: 'draft',
    title: 'Hello',
  });
  return response.data;
}

export async function loadEditors(): Promise<User[]> {
  const response = await fetch(`${API_ROOT}/users?role=editor`);
  return (await response.json()) as User[];
}

export async function loadUsers(): Promise<User[]> {
  const response = await client.get<User[]>('/users');
  return response.data;
}
