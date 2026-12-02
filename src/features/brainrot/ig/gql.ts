import { getKvJson, setKv } from '@/db';
import { t } from '@/i18n';
import { IgError } from './error';
import { IG_APP_ID } from './session';

/**
 * Consultas y cambios GraphQL que usa instagram.com (se ven en la pestaña de red de la web).
 * El número (doc_id) cambia cuando Instagram publica una versión nueva: la página escondida lo busca
 * primero en su propio código (`<Nombre>_instagramRelayOperation`) y si no lo tiene cargado usa este.
 */
export const GQL_DOCS = {
  /** bandeja: los primeros chats con su último mensaje */
  PolarisDirectInboxMobileQuery: '28692310003774607',
  /** bandeja: más chats (cursor) */
  IGDThreadListOffMsysPaginationQuery: '28804933902495089',
  /** un chat con sus 20 mensajes más nuevos (leerlo no lo marca como visto) */
  IGDThreadDetailQuery: '28998313686494898',
  /** mensajes más viejos de un chat (cursor) */
  IGDMessageListOffMsysQuery: '28574971342201921',
  IGDirectTextSendMutation: '28737274835943013',
  IGDirectReactionSendMutation: '39474926292156042',
  /** stories de varias personas de una vez */
  PolarisStoriesV3ReelPageStandaloneQuery: '29341065465524437',
  usePolarisStoriesV4LikeMutationLikeMutation: '26938887309082050',
  usePolarisStoriesV4LikeMutationUnlikeMutation: '26510485515280697',
  /** responder una story (mensaje directo a quien la subió) */
  IGDirectStoryShareReplyMutation: '29327482173525974',
  PolarisAPILikePostMutation: '28051398997871885',
  PolarisAPIUnlikePostMutation: '29100661379564082',
  PolarisAPISavePostMutation: '27326721586982367',
  PolarisAPIUnsavePostMutation: '27203919972607144',
  /** colecciones de guardados ("todo", las tuyas, audio) */
  PolarisProfileSavedTabContentQuery: '27584326974521636',
  /** posts de una colección (cursor) */
  PolarisSavedCollectionPageWWWQuery: '29009332198686334',
  PolarisAPICreateCollectionMutation: '27305499509043563',
  PolarisAPIEditCollectionMutation: '27163435549949671',
  PolarisAPIDeleteCollectionMutation: '27488645427493280',
  PolarisAPIEditCollectionAddMediaMutation: '27261476466806134',
  PolarisAPIEditCollectionRemoveMediaMutation: '27067931769494869',
  /** tu perfil: nombre, bio, foto, contadores y si tenés story */
  PolarisProfilePageContentQuery: '40158838120366999',
  /** posts de un perfil por @usuario (los primeros 12; el tuyo y los de cómics) */
  PolarisProfilePostsQuery: '39902305416081839',
  /** más posts (cursor) */
  PolarisProfilePostsTabContentQuery_connection: '39527599490219966',
  /** tus destacadas (nombre y portada) */
  PolarisProfileStoryHighlightsTrayContentQuery: '26970053832668570',
} as const;

export type GqlOp = keyof typeof GQL_DOCS;

/**
 * Corre adentro de instagram.com: arma el pedido igual que la web (tokens fb_dtsg/lsd de la página)
 * y devuelve la respuesta tal cual por postMessage, con el mismo formato que los GET/POST del puente.
 * Si vino con error, lo detecta `gqlFailure` del lado de rem (así se puede probar).
 */
// i18n-ok: JS que corre en instagram.com (solo comentarios en castellano)
export const gqlScript = (id: string, op: GqlOp, variables: Record<string, unknown>) => `
(function () {
  function reply(status, text) { window.ReactNativeWebView.postMessage(JSON.stringify({ igCall: ${JSON.stringify(id)}, status: status, text: text })); }
  function req(name) { try { return window.require(name); } catch (e) { return null; } }
  var html = null;
  function fromHtml(re) { html = html || document.documentElement.innerHTML; var m = html.match(re); return m ? m[1] : ''; }
  var dtsg = (req('DTSGInitialData') || {}).token || fromHtml(/"DTSGInitialData",\\[\\],\\{"token":"([^"]+)"/);
  var lsd = (req('LSD') || {}).token || fromHtml(/"LSD",\\[\\],\\{"token":"([^"]+)"/);
  var csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || '';
  var name = ${JSON.stringify(op)};
  var saved = ${JSON.stringify(GQL_DOCS[op])};
  var vars = ${JSON.stringify(variables)};
  var pageDoc = req(name + '_instagramRelayOperation');
  // el doc_id de la página va con sus variables "provistas" (__relay_internal__pv__…): una versión nueva puede pedir
  // alguna más y sin ella Instagram contesta missing_required_variable_value (v3.23: IGDThreadDetailQuery)
  function withProvided() {
    var out = {}, k;
    for (k in vars) out[k] = vars[k];
    var p = req(name + '$Parameters');
    var pv = p && p.params && p.params.providedVariables;
    if (pv) for (k in pv) { try { out[k] = pv[k].get(); } catch (e) {} }
    return out;
  }
  function post(doc, variables) {
    var body = new URLSearchParams({ __a: '1', __user: '0', fb_dtsg: dtsg, lsd: lsd, fb_api_caller_class: 'RelayModern', fb_api_req_friendly_name: name, variables: JSON.stringify(variables), server_timestamps: 'true', doc_id: String(doc) });
    return fetch('/api/graphql', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-CSRFToken': csrf, 'X-IG-App-ID': '${IG_APP_ID}', 'X-FB-LSD': lsd, 'X-FB-Friendly-Name': name, 'X-ASBD-ID': '129477' },
      body: body.toString(),
    }).then(function (r) {
      return r.text().then(function (t) {
        // a veces vienen varias respuestas JSON una por línea: la primera es la que importa
        var first = t.split('\\n')[0];
        // los errores "de Facebook" vienen con este prefijo antes del JSON
        if (first.indexOf('for (;;);') === 0) first = first.slice(9);
        return { status: r.status, text: first };
      });
    });
  }
  var first = pageDoc ? post(pageDoc, withProvided()) : post(saved, vars);
  first
    .then(function (res) {
      // si el doc_id de la página no aceptó las variables (no se ejecutó nada), se prueba con el guardado en rem.
      // field_exception (v3.28, tu perfil): el doc_id nuevo con variables provistas que esta página no tiene cargadas
      if (pageDoc && String(pageDoc) !== saved && /missing_required_variable|variable_value|invalid_variable|field_exception/i.test(res.text)) {
        return post(saved, vars);
      }
      return res;
    })
    .then(function (res) { reply(res.status, res.text); })
    .catch(function (e) { reply(0, String(e)); });
})();
true;`;

interface GqlJson {
  data?: Record<string, unknown> | null;
  errors?: { message?: string; summary?: string; description?: string }[];
  /** errores "de Facebook": `{ error: 1357004, errorSummary, errorDescription }` */
  error?: unknown;
  errorSummary?: string;
  errorDescription?: string;
  status?: string;
  message?: string;
}

/**
 * Si la respuesta GraphQL es en realidad un error, su motivo (el texto de Instagram, o '' si no dice nada); si no, null.
 * Un error en un campo suelto no la descarta si trajo datos (p. ej. los posts del perfil). En un cambio (mutación),
 * que no vuelva nada también es un error: antes eso pasaba como "enviado".
 */
export function gqlFailure(json: unknown, mutation = false): string | null {
  if (!json || typeof json !== 'object') return '';
  const j = json as GqlJson;
  const firstError = j.errors?.find(Boolean);
  const errorText = firstError ? String(firstError.message || firstError.description || firstError.summary || '') : null;
  if (j.status === 'fail') return String(j.message ?? errorText ?? '');
  if (j.error != null && !j.data) return String(j.errorDescription || j.errorSummary || j.error);
  const values = j.data && typeof j.data === 'object' ? Object.values(j.data) : [];
  const hasData = values.some((v) => v != null);
  if (errorText !== null && !hasData) return errorText;
  if (mutation && !hasData) return errorText ?? '';
  return null;
}

export const isMutation = (op: GqlOp) => op.endsWith('Mutation');

/**
 * Error con lo que dijo Instagram ("Instagram dijo: …"), así se ve el motivo real.
 * Con límite de pedidos no se recarga ni reintenta (empeoraría el bloqueo).
 */
export function igFailure(said: string | undefined, status?: number): IgError {
  const m = (said ?? '').trim().slice(0, 200);
  if (/wait a few minutes|\brate\b|rate.?limit|spam|too many/i.test(m)) return new IgError('rate', t('ig.errors.rateLimited'), status);
  return new IgError('http', m ? t('ig.errors.igSaid', { msg: m }) : t('ig.errors.badResponse'), status);
}


/* ---------- último error (para ver qué pasó cuando Instagram cambia su web) ---------- */

export interface IgLastError {
  /** qué se estaba haciendo: la operación GraphQL o la dirección pedida */
  step: string;
  /** login | timeout | http | offline | rate */
  reason: string;
  /** lo que dijo Instagram (o el error tal cual) */
  detail: string;
  status?: number;
  /** ISO */
  at: string;
}

export const IG_LAST_ERROR = 'ig_last_error';

export function saveIgError(step: string, reason: string, detail: string, status?: number): IgLastError {
  const e: IgLastError = { step, reason, detail, status, at: new Date().toISOString() };
  try {
    setKv(IG_LAST_ERROR, JSON.stringify(e));
  } catch {
    // sin base todavía (tests, arranque): alcanza con el aviso
  }
  if (__DEV__) console.warn('[ig] falló', step, reason, detail, status ?? ''); // i18n-ok: log de desarrollo
  return e;
}

export const getIgLastError = () => getKvJson<IgLastError | null>(IG_LAST_ERROR, null);

/** Id que la web inventa para cada mensaje que manda (sirve para no mandarlo dos veces) */
export function offlineThreadingId(now = Date.now()): string {
  const rand = BigInt(Math.floor(Math.random() * 4294967295)) & BigInt(0x3fffff);
  return ((BigInt(now) << BigInt(22)) | rand).toString();
}
