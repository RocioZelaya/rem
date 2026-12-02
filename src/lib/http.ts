import { t } from '@/i18n';

/**
 * Lee la respuesta como JSON sin romper cuando el servidor devuelve una página web
 * (un error 500, un desafío de Cloudflare…): en vez de "JSON Parse error: Unexpected character: <",
 * tira un error entendible con el código.
 */
export async function readJson<T = unknown>(res: Pick<Response, 'text' | 'status'>, who = t('money.http.server')): Promise<T> {
  const text = await res.text();
  if (/^\s*</.test(text)) throw new Error(t('money.http.html', { who, code: res.status }));
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(t('money.http.garbled', { who, code: res.status }));
  }
}

/** fetch con tiempo máximo (los servidores de subida a veces se cuelgan sin responder) */
export async function fetchWithTimeout(f: typeof fetch, url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await f(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(t('money.http.timeout'));
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
