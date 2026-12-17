/// <reference types="vite/client" />

const backendOrigin = (import.meta.env.VITE_AUTH_API_URL as string | undefined)?.trim().replace(/\/+$/, '');
export const accountServerConfigured = Boolean(backendOrigin);

export async function accountRequest<T>(path: string, body?: object, token?: string): Promise<T> {
  if (!backendOrigin || !backendOrigin.startsWith('https://')) {
    throw new Error('Account recovery requires a configured HTTPS account server.');
  }
  const headers = new Headers();
  if (body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${backendOrigin}/api/auth/${path}`, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(typeof result.detail === 'string' ? result.detail : 'Check your details and try again.');
  }
  return result;
}


export function shelterRunConnection() {
  const token = sessionStorage.getItem('genc_arena_access_token');
  if (!backendOrigin?.startsWith('https://') || !token) return null;
  return { url: backendOrigin.replace(/^https:/, 'wss:') + '/api/games/shelter-run', token };
}
