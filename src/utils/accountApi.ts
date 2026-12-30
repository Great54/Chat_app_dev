/// <reference types="vite/client" />
import { Capacitor } from "@capacitor/core";

const backendOrigin = (import.meta.env.VITE_AUTH_API_URL as string | undefined)?.trim().replace(/\/+$/, '');
export const accountServerConfigured = Boolean(backendOrigin);
export const localPreview = !backendOrigin && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
  && ['http:', 'https:'].includes(location.protocol) && !Capacitor.isNativePlatform();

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
    // Allow a sleeping service to start. Never automatically repeat account creation.
    signal: AbortSignal.timeout(['auth/register', 'auth/login', 'auth/forgot-password', 'auth/reset-password'].includes(path) ? 90000 : 15000),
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

// Older databases contain stock artwork. Keep host uploads, but use bundled landmarks for those defaults.
const legacyRoomImages = new Set([
  '/api/static/rooms/philippines.png',
  'https://images.unsplash.com/photo-1564507592333-c60657eea523?w=600&q=70',
  'https://images.unsplash.com/photo-1524492412937-b28074a5d7da?w=900&q=60',
  'https://images.unsplash.com/photo-1519181258491-c302bc59b46a?w=900&q=60',
]);

export function roomImage(path?: string | null) {
  if (path && legacyRoomImages.has(path)) return undefined;
  if (path?.startsWith('/api/static/') && backendOrigin) return backendOrigin + path;
  return path?.startsWith('https://') ? path : undefined;
}
