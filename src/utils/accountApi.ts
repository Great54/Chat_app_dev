/// <reference types="vite/client" />

const backendOrigin = (import.meta.env.VITE_AUTH_API_URL as string | undefined)?.trim().replace(/\/+$/, '');
export const accountServerConfigured = Boolean(backendOrigin);

export async function accountRequest<T>(path: string, body?: object, token?: string): Promise<T> {
  return serverRequest<T>(`auth/${path}`, body, token);
}

export async function serverRequest<T>(path: string, body?: object, token = accountToken(), method = body ? 'POST' : 'GET'): Promise<T> {
  if (!backendOrigin || !backendOrigin.startsWith('https://')) {
    throw new Error('A configured HTTPS account server is required.');
  }
  const headers = new Headers();
  if (body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${backendOrigin}/api/${path}`, {
    method,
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


export function accountToken() {
  return sessionStorage.getItem('genc_account_access_token') ?? sessionStorage.getItem('genc_arena_access_token') ?? undefined;
}

export function serverSocket(path: string) {
  const token = accountToken();
  if (!backendOrigin?.startsWith('https://') || !token) return null;
  return { url: backendOrigin.replace(/^https:/, 'wss:') + path, token };
}


export function shelterRunConnection() {
  return serverSocket('/api/games/shelter-run');
}
