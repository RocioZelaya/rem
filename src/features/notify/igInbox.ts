import { GQL_DOCS } from '@/features/brainrot/ig/gql';
import { mergeInboxPage } from '@/features/brainrot/ig/inbox';
import { isOwnPreview, parseInbox, type IgThread } from '@/features/brainrot/ig/parse';
import { IG_APP_ID, getIgWeb } from '@/features/brainrot/ig/session';
import { CHROME_UA } from '@/features/brainrot/userAgent';
import { notifyIgThreads, type IgNotifyThread } from './ig';
import { getPrefs } from './prefs';

/**
 * La bandeja de Instagram sin la página escondida (NTF-04, SYN-01, SYN-03): la misma consulta GraphQL que la
 * bandeja de la app, con un pedido común que usa las cookies de la sesión (en Android el fetch de la app
 * comparte las cookies con las WebView). Los tokens (fb_dtsg, lsd, csrf) salen del HTML de instagram.com.
 * (El pedido REST /api/v1/direct_v2/inbox/ responde 404 desde la web.) Sin los encabezados sec-fetch-* que
 * pone el navegador, Instagram contesta "Your Request Couldn't be Processed" (1357054).
 */
const IG = 'https://www.instagram.com';
/** Los tokens duran horas; se vuelven a pedir cada tanto o si Instagram los rechaza */
const TOKENS_MS = 30 * 60_000;

export interface IgTokens {
  dtsg: string;
  lsd: string;
  csrf: string;
  /** el App ID que la web usa para este user agent (el móvil no es el de escritorio) */
  appId: string;
  /** tu id de Instagram */
  actor: string;
}

/** Los tokens que la web pone en su HTML (null si no está la sesión) */
export function parseIgTokens(html: string): IgTokens | null {
  const pick = (re: RegExp) => html.match(re)?.[1] ?? '';
  const dtsg = pick(/"DTSGInitialData",\[\],\{"token":"([^"]+)"/);
  if (!dtsg) return null;
  return {
    dtsg,
    lsd: pick(/"LSD",\[\],\{"token":"([^"]+)"/),
    csrf: pick(/"csrf_token":"([^"]+)"/),
    appId: pick(/"X-IG-App-ID":"(\d+)"/) || IG_APP_ID,
    actor: pick(/"RelayAPIConfigDefaults",\[\],\{[^}]*?"actorID":"(\d+)"/),
  };
}

let tokens: (IgTokens & { at: number }) | null = null;

async function igTokens(fresh: boolean): Promise<IgTokens> {
  if (!fresh && tokens && Date.now() - tokens.at < TOKENS_MS) return tokens;
  // el mismo user agent que la WebView donde se inició sesión (si no, Instagram rechaza la cookie)
  const res = await fetch(`${IG}/direct/inbox/`, { headers: { 'user-agent': CHROME_UA, accept: 'text/html' }, credentials: 'include' });
  const html = await res.text();
  const parsed = parseIgTokens(html);
  // i18n-ok: diagnóstico interno (se anota en sync_errors y en el log, no se muestra)
  if (!parsed) throw new Error(/\/accounts\/login/.test(res.url) ? 'Instagram pide iniciar sesión de nuevo' : `Instagram no mandó los tokens (${res.status})`);
  tokens = { ...parsed, at: Date.now() };
  return tokens;
}

const INBOX_QUERY = 'PolarisDirectInboxMobileQuery';
const DEVICE = `${Date.now().toString(16)}-rem`;
// lo mismo que pide la bandeja de la app (inbox.ts)
const INBOX_VARIABLES = {
  device_id_for_iris_subscription: DEVICE,
  __relay_internal__pv__IGDIsProfessionalAccountGKrelayprovider: true,
  __relay_internal__pv__IGDPinnedThreadsRenderEnabledGKrelayprovider: true,
  __relay_internal__pv__IGDMaxUnreadMessagesCountrelayprovider: 5,
  __relay_internal__pv__IGDThreadListActionsEnabledGKrelayprovider: true,
};

async function inboxQuery(t: IgTokens, path = '/api/graphql/'): Promise<{ status: number; json: unknown; error: string | null }> {
  const body = new URLSearchParams({
    av: t.actor,
    __d: 'www',
    __a: '1',
    __user: '0',
    __comet_req: '7',
    fb_dtsg: t.dtsg,
    // la web lo calcula del fb_dtsg
    jazoest: `2${[...t.dtsg].reduce((n, c) => n + c.charCodeAt(0), 0)}`,
    lsd: t.lsd,
    fb_api_caller_class: 'RelayModern',
    fb_api_req_friendly_name: INBOX_QUERY,
    variables: JSON.stringify(INBOX_VARIABLES),
    server_timestamps: 'true',
    doc_id: GQL_DOCS[INBOX_QUERY],
  });
  const res = await fetch(`${IG}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'user-agent': CHROME_UA,
      'content-type': 'application/x-www-form-urlencoded',
      'x-csrftoken': t.csrf,
      'x-ig-app-id': t.appId,
      'x-ig-d': 'www',
      'x-fb-lsd': t.lsd,
      'x-fb-friendly-name': INBOX_QUERY,
      'x-asbd-id': '129477',
      origin: IG,
      referer: `${IG}/direct/inbox/`,
      'sec-fetch-site': 'same-origin',
      'sec-fetch-mode': 'cors',
      'sec-fetch-dest': 'empty',
      accept: '*/*',
    },
    body: body.toString(),
  });
  // a veces vienen varias respuestas JSON una por línea (la primera es la que importa) y con `for (;;);` adelante
  const first = (await res.text()).replace(/^for \(;;\);/, '').split('\n')[0];
  try {
    const json = JSON.parse(first) as { errors?: { message?: string; summary?: string }[]; error?: number; errorSummary?: string };
    const e = json.errors?.[0];
    // i18n-ok: diagnóstico interno (sync_errors / log)
    const error = e ? String(e.message || e.summary || 'error de Instagram') : json.error ? `${json.errorSummary ?? 'error'} (${json.error})` : null;
    // i18n-ok: diagnóstico interno
    return { status: res.status, json, error: error ?? (res.ok ? null : `Instagram respondió ${res.status}`) };
  } catch {
    // i18n-ok: diagnóstico interno
    return { status: res.status, json: null, error: `Instagram respondió ${res.status} sin JSON: ${first.slice(0, 80)}` };
  }
}

/** Los chats de la bandeja de la app, pasados a lo que usan los avisos (también los usa inbox.ts) */
export const toNotifyThreads = (list: IgThread[]): IgNotifyThread[] =>
  list.map((t) => ({ id: t.id, key: t.id, name: t.name, preview: t.preview, lastMsgAt: t.lastMsgAt, incoming: t.unread && !isOwnPreview(t.preview) }));

/** Lee la bandeja de Instagram con un pedido común (sin página escondida) y avisa lo nuevo (NTF-04) */
export async function igInBackground() {
  if (!getPrefs().ig.on || !getIgWeb()) return;
  let r = await inboxQuery(await igTokens(false));
  // tokens vencidos: se piden de nuevo una vez
  if (r.error) r = await inboxQuery(await igTokens(true));
  // i18n-ok: diagnóstico interno (sync_errors / log)
  if (r.error) throw new Error(`bandeja de Instagram: ${r.error}`);
  const { threads } = parseInbox(r.json);
  // i18n-ok: diagnóstico interno
  if (!threads.length) throw new Error(`bandeja de Instagram vacía (¿cambió la consulta?): ${JSON.stringify(r.json).slice(0, 200)}`);
  // con rem abierta, la lista de chats también se actualiza con esta lectura (IG-02)
  mergeInboxPage(threads);
  await notifyIgThreads(toNotifyThreads(threads));
}
