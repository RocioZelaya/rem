import { readJson } from '@/lib/http';
import { secureStorage } from '@/lib/secureStorage';

/**
 * Instagram API with Instagram Login (cuenta Creador).
 * Sin OAuth en el teléfono: el token de 60 días se genera en el dashboard de Meta y se pega en rem.
 * La renovación (refresh_access_token) no necesita el app secret.
 */
export const GRAPH = 'https://graph.instagram.com';
export const VERSION = 'v24.0';
const TOKEN_KEY = 'ig_token';

interface StoredToken {
  token: string;
  savedAt: number;
  expiresAt: number;
  username?: string;
  userId?: string;
}

export async function getToken(): Promise<StoredToken | null> {
  const raw = await secureStorage.get(TOKEN_KEY);
  return raw ? (JSON.parse(raw) as StoredToken) : null;
}

async function storeToken(t: StoredToken) {
  await secureStorage.set(TOKEN_KEY, JSON.stringify(t));
}

export async function clearToken() {
  await secureStorage.remove(TOKEN_KEY);
}

async function get<T>(path: string, params: Record<string, string>): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${GRAPH}/${path}?${qs}`);
  const json = await readJson<{ error?: { message?: string } } & T>(res, 'Instagram');
  if (!res.ok || json.error) throw new Error(json.error?.message ?? `HTTP ${res.status}`);
  return json as T;
}

/** Guarda un token nuevo y verifica que funcione */
export async function connect(token: string) {
  const me = await get<{ user_id?: string; id: string; username: string }>(`${VERSION}/me`, {
    fields: 'user_id,username',
    access_token: token.trim(),
  });
  await storeToken({
    token: token.trim(),
    savedAt: Date.now(),
    expiresAt: Date.now() + 60 * 86400000,
    username: me.username,
    userId: me.user_id ?? me.id,
  });
  return me.username;
}

const DAY = 86400000;

/**
 * Renueva el token una vez por día como mucho (Meta pide que tenga más de 24 h). Se renueva siempre,
 * no solo cerca del vencimiento: el vencimiento guardado es una estimación (un token pegado pudo
 * haberse generado días antes) y así alcanza con abrir rem una vez cada 60 días (INT-04).
 */
async function ensureFresh(t: StoredToken): Promise<StoredToken> {
  if (Date.now() - t.savedAt < DAY) return t;
  const r = await get<{ access_token: string; expires_in: number }>('refresh_access_token', {
    grant_type: 'ig_refresh_token',
    access_token: t.token,
  });
  const next = { ...t, token: r.access_token, savedAt: Date.now(), expiresAt: Date.now() + r.expires_in * 1000 };
  await storeToken(next);
  return next;
}

let refreshing: Promise<StoredToken | null> | null = null;
/** El token listo para usar, renovado si toca; nunca dos renovaciones a la vez (abrir rem, tarea de fondo, publicar) */
export function freshToken(): Promise<StoredToken | null> {
  refreshing ??= getToken()
    .then((t) => (t ? ensureFresh(t) : null))
    .finally(() => (refreshing = null));
  return refreshing;
}
