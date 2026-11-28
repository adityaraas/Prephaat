import { posix } from 'node:path';

export type AccountRole = 'student' | 'faculty' | 'admin';
export function accountRole(value: unknown): AccountRole {
  return value === 'faculty' || value === 'admin' ? value : 'student';
}
export function isStaff(value: unknown): boolean {
  return value === 'faculty' || value === 'admin';
}
export function staffOnlyRoute(method: string, pathname: string, search: URLSearchParams): boolean {
  // Match the file server's path normalization, including Windows filename aliases.
  const path = posix.normalize(pathname).toLowerCase().replace(/[/. ]+$/, '');
  if (['/faculty', '/faculty.html', '/records', '/records.html'].includes(path)) return true;
  if (path === '/api/users' || path === '/api/faculty/claim') return true;
  if (path === '/api/materials') return method !== 'GET' || search.get('mine') === '1';
  return /^\/api\/materials\/\d+$/.test(path);
}
