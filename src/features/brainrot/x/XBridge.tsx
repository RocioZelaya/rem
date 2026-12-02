import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { getKv, useQuery } from '@/db';
import { lang, t, type MsgKey } from '@/i18n';
import { newId } from '@/lib/random';
import { getXConfig, xLocked } from '../useXBudget';
import { getXAccount, sameHandle, X_DEBUG } from './account';
import { enrichTweets, fetchFeed, translateTweets, useXStore } from './store';
import { isSeen, pickFresh, seenCount } from './seen';
import { reasonOf, saveXError, type XDiag, type XReason } from './errors';
import {
  accountScript,
  bookmarksScript,
  feedScript,
  handleFromUrlScript,
  INTERCEPT,
  KNOWN_QUERY_IDS,
  OPS,
  postScript,
  profileMoreScript,
  profileScript,
  replyScript,
  threadMoreScript,
  threadScript,
  toggleScript,
  translateScript,
} from './scripts';
import { collect, readDetailPages, readThread, safeParse, type ThreadPage } from './thread';
import { mergeByTime, mergePages, parseBookmarks, parseTimeline, parseUser, parseUserTweets, withCursor, type Captured, type XProfile } from './timeline';
import type { Thread, ThreadMore, Tweet, XAccount, XFeedResult, XToggle } from './types';

/**
 * rem lee x.com con la sesión de la usuaria en una WebView invisible.
 * Cada pedido carga una página, corre un script (ver scripts.ts) y espera su respuesta.
 * Los pedidos van de a uno, en fila.
 */

/** User-agent de Chrome para Android: con el de WebView ("; wv") X entra en un loop de login */
import { CHROME_UA } from '../userAgent';

export { CHROME_UA };

const ALLOWED_HOST = /(^|\.)(x\.com|twitter\.com|twimg\.com)$/;

/**
 * Errores que manda el script de x.com (scripts.ts los escribe en castellano) → texto en el idioma de la app.
 * Las claves son los textos tal cual vienen del script.
 */
const SCRIPT_ERRORS: Record<string, MsgKey> = {
  'sin conexión': 'x.bridge.offline',
  'sin usuario': 'x.bridge.noUser',
  'no encontré el tweet': 'x.bridge.tweetNotFound',
  'no encontré el botón': 'x.bridge.buttonNotFound',
  'no apareció el menú de retweet': 'x.bridge.noRetweetMenu',
  'X no confirmó el me gusta': 'x.bridge.likeNotConfirmed',
  'X no confirmó el retweet': 'x.bridge.retweetNotConfirmed',
  'X no confirmó el guardado': 'x.bridge.bookmarkNotConfirmed',
  'no encontré la sesión de x.com': 'x.bridge.noSession',
  'no encontré el token de x.com': 'x.bridge.noToken',
  'X no tradujo': 'x.bridge.noTranslation',
  'no se abrió el editor': 'x.bridge.noEditor',
  'Ese tweet ya no está (¿lo borraron?). No respondí, para que no salga como un tweet suelto.': 'x.bridge.tweetGone',
  'X no dejó publicar la respuesta.': 'x.bridge.replyBlocked',
  'No sé si se publicó: fijate en x.com antes de reintentar.': 'x.bridge.replyUnknown',
  'no encontré dónde subir las fotos': 'x.bridge.noUploadInput',
  'las fotos no se terminaron de subir': 'x.bridge.photosNotUploaded',
  'X no dejó publicar (¿texto muy largo?)': 'x.bridge.postBlocked',
  'X no confirmó la publicación': 'x.bridge.postNotConfirmed',
};

/** El error del script traducido; si no es uno conocido (una excepción de JS), tal cual */
function scriptError(raw: string): string {
  const key = SCRIPT_ERRORS[raw];
  if (key) return t(key);
  const status = raw.match(/^X respondió (\d+)$/);
  return status ? t('x.bridge.httpStatus', { status: status[1] }) : raw;
}

export class XError extends Error {
  /** por qué falló, para la tarjeta de error y x_last_error (X-20) */
  reason: XReason;
  constructor(
    public code: 'login' | 'timeout' | 'failed',
    message?: string,
    reason?: XReason,
  ) {
    // lo que ve ella va en su idioma (la página manda "timeout"/"login" pelados)
    super(code === 'timeout' ? t('x.bridge.timeout') : code === 'login' ? t('x.bridge.login') : message ? scriptError(message) : t('x.bridge.noResponse'));
    this.reason = reason ?? (code === 'failed' ? reasonOf(message) : code);
  }
}

interface Command {
  id: string;
  /** qué se pide (feed, thread…), para el último error */
  step: string;
  url: string;
  script: string;
  timeoutMs: number;
  resolve: (data: unknown) => void;
  reject: (e: XError) => void;
}

/** Lo que manda el script: datos y lo que vio la página */
type Reply<T> = T & { diag?: XDiag };

/** Falla de lectura (no del script): X mandó algo pero no se entendió, o no mandó nada */
function unreadable(step: string, captured: number, diag?: XDiag): XError {
  const reason: XReason = captured ? 'unreadable' : 'empty';
  saveXError(step, reason, diag);
  return new XError('failed', t('x.bridge.badPage'), reason);
}

export interface XApi {
  feed: (limit: number) => Promise<XFeedResult>;
  /** Cuenta con la sesión abierta, o null si no se pudo saber */
  account: () => Promise<XAccount | null>;
  /** `original`: ya es el id del tweet original (no se vuelve a pedir si vino otro) */
  thread: (tweetId: string, original?: boolean) => Promise<Thread>;
  /** Más respuestas de un hilo (`more` de la página anterior) */
  threadMore: (tweetId: string, more: ThreadMore) => Promise<{ replies: Tweet[]; more: ThreadMore | null }>;
  /** Páginas de TweetDetail por la API (cursor null = la primera: el hilo entero) */
  detail: (tweetId: string, query: string, cursor: string | null) => Promise<{ tweet: Tweet | null; replies: Tweet[]; more: ThreadMore | null; gone: boolean }>;
  toggle: (tweet: Tweet, action: XToggle) => Promise<Tweet>;
  reply: (tweetId: string, text: string) => Promise<void>;
  /** Perfil (propio o ajeno): datos de la cuenta y la primera página de tweets y retweets */
  profile: (handle: string) => Promise<XProfilePage & { user: XProfile | null; pinnedId: string | null }>;
  /** Página siguiente de los tweets de un perfil (`more` de la página anterior) */
  profileMore: (handle: string, more: XProfileMore) => Promise<XProfilePage>;
  /** Tus guardados de X */
  bookmarks: () => Promise<Tweet[]>;
  /** Traducciones al idioma de la app (JSON crudo de cada tweet que X pudo traducir) */
  translate: (ids: string[]) => Promise<Record<string, string>>;
  /** Tweet nuevo con hasta 4 fotos (en base64) */
  post: (text: string, photos: { b64: string; type: string; name: string }[]) => Promise<void>;
}

/** Lo que hace falta para pedir la página siguiente de un perfil */
export interface XProfileMore {
  /** el pedido de tweets que hizo x.com (UserOriginalsTimeline, UserTweets…) */
  query: string;
  cursor: string;
  /** los retweets van en otro pedido desde nov 2026 (UserRepostsTimeline) */
  reposts?: { query: string; cursor: string } | null;
}

export interface XProfilePage {
  tweets: Tweet[];
  /** null = no hay más */
  more: XProfileMore | null;
}

const XContext = createContext<XApi | null>(null);

export function useX(): XApi {
  const ctx = useContext(XContext);
  if (!ctx) throw new Error('useX() necesita XBridgeProvider'); // i18n-ok: error de programación, no lo ve ella
  return ctx;
}

/** Pedidos en espera como mucho (el que está corriendo no cuenta) */
const QUEUE_MAX = 8;

export function XBridgeProvider({ children }: { children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const queue = useRef<Command[]>([]);
  const currentRef = useRef<Command | null>(null);
  const [current, setCurrent] = useState<Command | null>(null);
  const debug = useQuery(() => getKv(X_DEBUG) === '1');
  /** token público de la web de X (sale de su main.js, que pesa varios MB: se baja una vez) */
  const bearer = useRef<string | null>(null);
  /** id del pedido de retweets de un perfil (cambia con cada versión de x.com: si falla, se busca en su JS) */
  const repostsQuery = useRef<string | null>(KNOWN_QUERY_IDS.UserRepostsTimeline);

  // al desmontar, nada queda esperando para siempre
  useEffect(
    () => () => {
      for (const c of [...queue.current, currentRef.current]) c?.reject(new XError('failed'));
      queue.current = [];
    },
    [],
  );

  const next = useCallback(() => {
    currentRef.current = queue.current.shift() ?? null;
    setCurrent(currentRef.current);
  }, []);

  const finish = useCallback(
    (id: string, result: { ok: boolean; data?: unknown; error?: string; diag?: XDiag }) => {
      const cmd = currentRef.current;
      if (!cmd || cmd.id !== id) return;
      if (result.ok) cmd.resolve(result.data && typeof result.data === 'object' ? { ...result.data, diag: result.diag } : result.data);
      else {
        const e = new XError(result.error === 'login' ? 'login' : result.error === 'timeout' ? 'timeout' : 'failed', result.error);
        saveXError(cmd.step, e.reason, result.diag, result.error);
        cmd.reject(e);
      }
      next();
    },
    [next],
  );

  useEffect(() => {
    if (!current) return;
    const t = setTimeout(() => finish(current.id, { ok: false, error: 'timeout', diag: { url: current.url } }), current.timeoutMs);
    return () => clearTimeout(t);
  }, [current, finish]);

  const enqueue = useCallback(
    <T,>(step: string, url: string, makeScript: (id: string) => string, timeoutMs = 30000) =>
      new Promise<Reply<T>>((resolve, reject) => {
        const id = newId();
        // con muchos pedidos esperando (cada uno puede tardar hasta 2 min) se descartan primero las lecturas
        // repetibles (feed, traducciones): antes la cola crecía sin tope, con sus fotos y promesas
        while (queue.current.length >= QUEUE_MAX) {
          const i = queue.current.findIndex((c) => c.step === 'feed' || c.step === 'translate');
          const [old] = queue.current.splice(i >= 0 ? i : 0, 1);
          old.reject(new XError('timeout'));
        }
        queue.current.push({ id, step, url, script: makeScript(id), timeoutMs, resolve: resolve as (d: unknown) => void, reject });
        if (!currentRef.current) next();
      }),
    [next],
  );

  const api = useMemo<XApi>(() => {
    const self: XApi = {
      feed: async (limit) => {
        // X-21: se piden más de los que se muestran (hasta el doble si ya vio tweets) para que, sacando
        // los que ya vio, queden suficientes nuevos
        const want = limit + Math.min(limit, seenCount());
        const r = await enqueue<{ json: Captured[]; tweets: Tweet[]; me: XFeedResult['me'] }>('feed', 'https://x.com/home', (id) => feedScript(id, want), 60000);
        // Lo normal: las respuestas JSON de x.com. El HTML queda de respaldo (también si X cambió su JSON y no se entiende)
        const json = collect(r, OPS.home);
        const fromJson = mergePages(json.map((c) => safeParse(c.text, parseTimeline) ?? []));
        // solo los que no vio; si quedan muy pocos, algunos ya vistos al final (el recorte va después de filtrar)
        const tweets = pickFresh(fromJson.length ? fromJson : r.tweets, isSeen, limit);
        if (!tweets.length) throw unreadable('feed', json.length, r.diag);
        if (json.length && !fromJson.length) saveXError('feed', 'unreadable', r.diag, 'JSON sin tweets: se leyó el HTML'); // i18n-ok: diagnóstico
        return { tweets, me: r.me };
      },
      account: async () => {
        const me = await enqueue<(Partial<XAccount> & { uid?: string | null }) | null>('account', 'https://x.com/home', accountScript, 20000);
        if (me?.handle) return { handle: me.handle, name: me.name || me.handle, avatar: me.avatar ?? null };
        if (!me?.uid) return null;
        // Solo se sabe el número de usuario: el perfil lo dice la dirección a la que redirige X
        const p = await enqueue<XAccount>('account', `https://x.com/i/user/${me.uid}`, handleFromUrlScript, 20000).catch(() => null);
        return p?.handle ? { handle: p.handle, name: p.name, avatar: p.avatar } : null;
      },
      thread: async (tweetId, original = false) => {
        const r = await enqueue<ThreadPage>('thread', `https://x.com/i/status/${tweetId}`, (id) => threadScript(id, tweetId), 45000);
        const th = readThread(r, tweetId);
        let { tweet, replies, more } = th;
        let gone = th.gone;
        let apiError: XError | null = null;
        // abierto por el id de un retweet: x.com trae el retweet solo, las respuestas cuelgan del original
        if (tweet && tweet.id !== tweetId && !original && !replies.length) return self.thread(tweet.id, true);
        // La página no trajo el hilo (x.com transmite el HTML de a pedazos y el TweetDetail puede llegar
        // cortado, no llegar o no entenderse): se pide el mismo TweetDetail por la API, como hace la web,
        // antes de decir que falló (v3.23)
        if (!th.gone && !th.detail && !replies.length && (!tweet || (tweet.replyCount ?? 1) > 0)) {
          const page = await self.detail(tweetId, th.detailUrl, null).catch((e: XError) => ((apiError = e), null));
          if (page) {
            tweet = tweet ?? page.tweet;
            ({ replies, more } = page);
            gone = gone || page.gone;
          }
        }
        if (!tweet) {
          if (apiError && (apiError as XError).code === 'login') throw apiError;
          const why = `ops: ${th.ops.join(',') || '-'}; api: ${apiError ? (apiError as XError).message : 'sin el tweet'}`; // i18n-ok: diagnóstico
          if (gone) {
            saveXError('thread', 'empty', r.diag, `el tweet no está (${why})`); // i18n-ok: diagnóstico
            throw new XError('failed', t('x.bridge.threadGone'), 'empty');
          }
          saveXError('thread', th.ops.length ? 'unreadable' : 'empty', r.diag, why);
          throw new XError('failed', t(th.ops.length ? 'x.bridge.badPage' : 'x.bridge.threadEmpty'), th.ops.length ? 'unreadable' : 'empty');
        }
        if (th.ops.length && !th.fromJson) saveXError('thread', 'unreadable', r.diag, 'JSON sin el tweet: se leyó el HTML'); // i18n-ok: diagnóstico
        // x.com (nov 2026) arma en el HTML solo el tweet y un cursor: las respuestas llegan en la página
        // siguiente, que la web pide al bajar. Se pide igual que ella
        if (!replies.length && more && (tweet.replyCount ?? 1) > 0) {
          // si falla (también un 401 por un token público vencido) queda lo que ya se leyó, con "ver más respuestas"
          const page = await self.threadMore(tweetId, more).catch(() => null);
          if (page) ({ replies, more } = page);
        }
        const missing = !replies.length && (tweet.replyCount ?? 0) > 0;
        if (missing) {
          // i18n-ok: diagnóstico
          saveXError('thread', 'empty', r.diag, `X dice ${tweet.replyCount} respuestas y no mandó ninguna (ops: ${th.ops.join(',')}; api: ${apiError ? (apiError as XError).message : 'ok'})`);
        }
        return { tweet, replies, more, missing };
      },
      detail: async (tweetId, query, cursor) => {
        // una página liviana de x.com (para tener su sesión); el pedido es el mismo TweetDetail que pide la web
        const r = await enqueue<{ bearer: string; texts: string[] }>(
          'threadMore',
          'https://x.com/robots.txt',
          (id) => threadMoreScript(id, query, cursor, bearer.current),
          45000,
        ).catch((e: XError) => {
          // un 401 puede ser el token público vencido: la próxima vez se busca en el JS de x.com (como translate)
          bearer.current = null;
          throw e;
        });
        bearer.current = r.bearer;
        const page = readDetailPages(r.texts, tweetId, query, cursor);
        if (!page) {
          saveXError('threadMore', 'unreadable', r.diag);
          throw new XError('failed', t('x.bridge.badPage'), 'unreadable');
        }
        return page;
      },
      threadMore: async (tweetId, more) => {
        const page = await self.detail(tweetId, more.query, more.cursor);
        return { replies: page.replies, more: page.more };
      },
      // espera que la página se hidrate y reintenta el retweet hasta 4 veces: puede tardar ~60 s en el peor caso
      toggle: async (tweet, action) => (await enqueue<Tweet>('toggle', tweet.url, (id) => toggleScript(id, tweet.id, action), 100000)) as Tweet,
      reply: async (tweetId, text) => {
        // el script puede tardar ~35 s en tocar "Responder" y confirmar: con menos, rem decía "falló" y la respuesta ya había salido
        await enqueue<object>('reply', `https://x.com/intent/post?in_reply_to=${tweetId}&text=${encodeURIComponent(text)}`, (id) => replyScript(id, text), 90000);
      },
      profile: async (handle) => {
        const r = await enqueue<{ json: Captured[]; ssr: string[]; base: string | null; bearer: string | null; repostsQid: string | null }>(
          'profile',
          `https://x.com/${encodeURIComponent(handle)}`,
          (id) => profileScript(id, { bearer: bearer.current, repostsQid: repostsQuery.current }),
          60000,
        );
        if (r.bearer) bearer.current = r.bearer;
        if (r.repostsQid) repostsQuery.current = r.repostsQid;
        const users = collect(r, OPS.user);
        const user = users.map((c) => safeParse(c.text, parseUser)).find(Boolean) ?? null;
        const timelines = collect(r, OPS.userTweets);
        const posts = timelines.filter((c) => c.op !== 'UserRepostsTimeline');
        const reposts = timelines.filter((c) => c.op === 'UserRepostsTimeline');
        const postPages = posts.map((c) => safeParse(c.text, parseUserTweets)).filter((x) => !!x);
        const repostPages = reposts.map((c) => safeParse(c.text, parseUserTweets)).filter((x) => !!x);
        if (!user && !postPages.some((p) => p.tweets.length)) {
          // una cuenta que no existe tampoco trae usuario: eso lo dice la pantalla; acá solo queda anotado
          saveXError('profile', users.length || posts.length ? 'unreadable' : 'empty', r.diag);
        }
        const pinnedId = postPages.find((p) => p.pinnedId)?.pinnedId ?? null;
        const own = mergePages(postPages.map((p) => p.tweets));
        const rts = mergePages(repostPages.map((p) => p.tweets));
        const sorted = mergeByTime(own.filter((x) => x.id !== pinnedId), rts);
        const pinned = own.find((x) => x.id === pinnedId);
        const cursor = postPages.length ? postPages[postPages.length - 1].cursor : null;
        const rcursor = repostPages.length ? repostPages[repostPages.length - 1].cursor : null;
        const query = posts.find((c) => c.url)?.url ?? r.base;
        const rquery = reposts.find((c) => c.url)?.url ?? null;
        return {
          user,
          tweets: pinned ? [pinned, ...sorted] : sorted,
          pinnedId,
          more: query && cursor ? { query, cursor, reposts: rquery && rcursor ? { query: rquery, cursor: rcursor } : null } : null,
        };
      },
      profileMore: async (handle, more) => {
        const urls = [withCursor(more.query, more.cursor), ...(more.reposts ? [withCursor(more.reposts.query, more.reposts.cursor)] : [])];
        const r = await enqueue<{ bearer: string; texts: string[] }>(
          'profileMore',
          `https://x.com/${encodeURIComponent(handle)}`,
          (id) => profileMoreScript(id, urls, bearer.current),
          45000,
        ).catch((e: XError) => {
          if (e.code !== 'login') bearer.current = null;
          throw e;
        });
        bearer.current = r.bearer;
        const page = safeParse(r.texts[0] ?? '', parseUserTweets);
        if (!page) {
          saveXError('profileMore', 'unreadable', r.diag);
          throw new XError('failed', t('x.bridge.badPage'), 'unreadable');
        }
        const rpage = r.texts[1] ? safeParse(r.texts[1], parseUserTweets) : null;
        // sin tweets nuevos o con el mismo cursor, se llegó al final
        const nextPosts = page.tweets.length && page.cursor && page.cursor !== more.cursor ? page.cursor : null;
        const nextReposts = more.reposts && rpage?.tweets.length && rpage.cursor && rpage.cursor !== more.reposts.cursor ? rpage.cursor : null;
        const tweets = mergeByTime(page.tweets, rpage?.tweets ?? []);
        const reposts = nextReposts && more.reposts ? { query: more.reposts.query, cursor: nextReposts } : null;
        const more2 = nextPosts ? { query: more.query, cursor: nextPosts, reposts } : reposts ? { query: more.reposts!.query, cursor: reposts.cursor, reposts: null } : null;
        return { tweets, more: more2 };
      },
      bookmarks: async () => {
        const r = await enqueue<{ json: Captured[]; ssr: string[] }>('bookmarks', 'https://x.com/i/bookmarks', (id) => bookmarksScript(id), 45000);
        const json = collect(r, OPS.bookmarks);
        const list = mergePages(json.map((c) => safeParse(c.text, parseBookmarks) ?? []));
        // sin guardados de verdad, X igual manda la lista (vacía): solo es error si no mandó nada
        if (!json.length) throw unreadable('bookmarks', 0, r.diag);
        return list;
      },
      translate: async (ids) => {
        try {
          const r = await enqueue<{ bearer: string; out: Record<string, string> }>('translate', 'https://x.com/home', (id) => translateScript(id, ids, bearer.current, lang()));
          bearer.current = r.bearer;
          return r.out;
        } catch (e) {
          // si X cambió el token, la próxima vez se vuelve a buscar en su JS
          bearer.current = null;
          throw e;
        }
      },
      post: async (text, photos) => {
        // con fotos el script espera hasta ~85 s (subirlas, publicar y confirmar)
        await enqueue<object>('post', `https://x.com/compose/post?text=${encodeURIComponent(text)}`, (id) => postScript(id, photos, text), 120000);
      },
    };
    return self;
  }, [enqueue]);

  // Al abrir rem: si hay cuenta y queda visita esta hora, el inicio se lee en segundo plano
  useEffect(() => {
    const t = setTimeout(() => {
      const account = getXAccount();
      if (!account || xLocked()) return;
      fetchFeed(api, getXConfig().tweetsPerSession)
        .then(({ tweets, me }) => {
          // vacío casi siempre es una sesión rota: no se guarda, así la pantalla lo vuelve a pedir y avisa
          if (!tweets.length || (me?.handle && !sameHandle(me.handle, account.handle))) return;
          useXStore.getState().setFeed(tweets);
          enrichTweets(tweets.map((x) => x.id));
          translateTweets(api, tweets);
        })
        .catch(() => {
          // sin conexión o sesión vencida: la pantalla de X lo muestra cuando se entra
        });
    }, 2000);
    return () => clearTimeout(t);
  }, [api]);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data) as { cmdId: string; ok: boolean; data?: unknown; error?: string };
      if (msg.cmdId) finish(msg.cmdId, msg);
    } catch {
      // mensajes de la página que no son nuestros
    }
  };

  return (
    <XContext.Provider value={api}>
      {children}
      {current && (
        // Invisible pero con tamaño de pantalla: X necesita un viewport real para cargar el feed.
        // En modo "ver qué hace rem" se muestra achicada en una esquina.
        <View
          pointerEvents="none"
          style={
            debug
              ? {
                  position: 'absolute',
                  width,
                  height,
                  right: -width * 0.33,
                  top: -height * 0.33,
                  transform: [{ scale: 0.34 }],
                  zIndex: 99,
                  elevation: 20,
                  borderWidth: 3,
                  borderColor: '#B85C7A',
                }
              : // Fuera de la pantalla (no encima con opacidad 0: en Android tapaba las fotos del feed mientras cargaba)
                { position: 'absolute', top: 0, left: width * 2, width, height }
          }
        >
          <WebView
            key={current.id}
            source={{ uri: current.url }}
            injectedJavaScriptBeforeContentLoaded={INTERCEPT}
            webviewDebuggingEnabled={__DEV__}
            injectedJavaScript={current.script}
            onMessage={onMessage}
            // sin conexión la página no carga y el script nunca corre: se corta enseguida (i18n-ok: XError lo traduce)
            onError={() => finish(current.id, { ok: false, error: 'sin conexión' })}
            // si X manda al login, el pedido en curso termina enseguida con "login" (no espera el tiempo máximo)
            onNavigationStateChange={(nav) => {
              if (current && /x\.com\/(i\/flow\/login|login|i\/flow\/signup)/.test(nav.url)) finish(current.id, { ok: false, error: 'login' });
            }}
            userAgent={CHROME_UA}
            domStorageEnabled
            thirdPartyCookiesEnabled
            setSupportMultipleWindows={false}
            mediaPlaybackRequiresUserAction
            onShouldStartLoadWithRequest={(r) => {
              try {
                return ALLOWED_HOST.test(new URL(r.url).hostname) || r.url.startsWith('about:');
              } catch {
                return false;
              }
            }}
            style={{ width, height }}
          />
        </View>
      )}
    </XContext.Provider>
  );
}
