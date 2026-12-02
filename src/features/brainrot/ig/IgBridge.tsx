import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, useWindowDimensions, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { t } from '@/i18n';
import { newId } from '@/lib/random';
import { CHROME_UA } from '../x/XBridge';
import { IgError } from './error';
import { gqlFailure, gqlScript, igFailure, isMutation, saveIgError, type GqlOp } from './gql';
import { igReloaded } from './inbox';
import { IG_APP_ID, useIgWeb } from './session';

/**
 * Puente a la API interna de instagram.com (la que usa la web), con la sesión de la usuaria.
 * Una página de instagram.com queda abierta fuera de la pantalla y rem le pide que haga los
 * pedidos desde adentro: así llevan las cookies y el token CSRF de esa sesión.
 */

export { IgError };

export interface IgApi {
  get: <T>(path: string) => Promise<T>;
  /** Consulta o cambio GraphQL de la web (los mismos que usa instagram.com), sin mover la página */
  gql: <T>(op: GqlOp, variables: Record<string, unknown>) => Promise<T>;
  /** Corre una función async (texto JS) adentro de instagram.com y devuelve lo que retorna */
  run: <T>(body: string, timeoutMs?: number) => Promise<T>;
  /** Lleva la página escondida a otra dirección de instagram.com y espera que cargue */
  goto: (path: string, opts?: { full?: boolean }) => Promise<void>;
}

const IgContext = createContext<IgApi | null>(null);
const IgReadyContext = createContext(false);

/** La API no cambia de identidad: los efectos que dependen de ella no se relanzan solos */
export function useIg(): IgApi {
  const ctx = useContext(IgContext);
  if (!ctx) throw new Error('useIg() necesita IgBridgeProvider');
  return ctx;
}

/** true cuando la página de instagram.com está lista para recibir pedidos */
export const useIgReady = () => useContext(IgReadyContext);

interface Pending {
  resolve: (d: unknown) => void;
  reject: (e: IgError) => void;
  timer: ReturnType<typeof setTimeout>;
  /** ya se mandó a la página (si la página se recarga, no va a contestar) */
  sent?: boolean;
}

/** El pedido corre adentro de instagram.com y devuelve el JSON por postMessage */
const callScript = (id: string, path: string) => `
(function () {
  var csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || '';
  var headers = { 'X-IG-App-ID': '${IG_APP_ID}', 'X-CSRFToken': csrf, 'X-Requested-With': 'XMLHttpRequest', 'X-ASBD-ID': '129477' };
  fetch(${JSON.stringify(path)}, { headers: headers, credentials: 'include' })
    .then(function (r) {
      return r.text().then(function (t) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ igCall: ${JSON.stringify(id)}, status: r.status, url: r.url, text: t }));
      });
    })
    .catch(function (e) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ igCall: ${JSON.stringify(id)}, status: 0, text: String(e) }));
    });
})();
true;`;

/** Envuelve código para correrlo en la página y devolver el resultado como un pedido más */
const runScript = (id: string, body: string) => `
(function () {
  (async function () { ${body} })()
    .then(function (v) { window.ReactNativeWebView.postMessage(JSON.stringify({ igCall: ${JSON.stringify(id)}, status: 200, text: JSON.stringify(v === undefined ? null : v) })); })
    .catch(function (e) { window.ReactNativeWebView.postMessage(JSON.stringify({ igCall: ${JSON.stringify(id)}, status: 500, text: JSON.stringify({ status: 'fail', message: String(e && e.message || e) }) })); });
})();
true;`;

/** Cada cuánto se recarga la página escondida, si está libre */
const RECYCLE_MS = 60 * 60_000;
/** Pasado esto sin poder recargarla (siempre había algo en curso), los pedidos nuevos esperan a que se recargue */
const RECYCLE_FORCE_MS = 90 * 60_000;

/**
 * La página escondida nunca se ve: sus animaciones (ruedita, brillos de "cargando") se cortan al instante.
 * Con animaciones infinitas el WebView dibujaba 60 cuadros por segundo todo el tiempo (PEN-07).
 * Duran 1 ms y no `none`: así igual llegan los `animationend`/`transitionend` que espera instagram.com.
 * Va como hoja "adoptada" (fuera del DOM): instagram.com reescribe su <head> y una etiqueta <style> se perdía.
 * Corre antes de cargar y otra vez al terminar (no se duplica).
 */
export const STILL_SCRIPT = `
(function () {
  var css = '*,*::before,*::after{animation-duration:1ms!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:1ms!important;transition-delay:0s!important}';
  function add() {
    try {
      if (window.__remStill && document.adoptedStyleSheets.indexOf(window.__remStill) >= 0) return;
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      window.__remStill = sheet;
      document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
    } catch (e) {
      if (document.getElementById('rem-still')) return;
      var s = document.createElement('style');
      s.id = 'rem-still';
      s.textContent = css;
      (document.head || document.documentElement).appendChild(s);
    }
  }
  add();
  document.addEventListener('DOMContentLoaded', add);
  window.addEventListener('load', add);
})();
true;`;

export function IgBridgeProvider({ children }: { children: ReactNode }) {
  const account = useIgWeb();
  // cada escritura en la base re-lee la cuenta como objeto nuevo: las funciones dependen solo de si hay sesión
  const hasAccount = !!account;
  const { width, height } = useWindowDimensions();
  const web = useRef<WebView>(null);
  const pending = useRef(new Map<string, Pending>());
  const [ready, setReadyState] = useState(false);
  // las operaciones encadenadas leen el estado actual (no el del momento en que se armó la función)
  const readyRef = useRef(false);
  const setReady = (v: boolean) => {
    readyRef.current = v;
    setReadyState(v);
  };

  const [uri, setUri] = useState('https://www.instagram.com/direct/inbox/');
  /** Quienes esperan que termine de cargar la página (`goto`) */
  const loaded = useRef(new Set<() => void>());
  /** Pasó mucho sin recargar: no se mandan pedidos nuevos hasta que terminen los que están en vuelo y se recargue */
  const draining = useRef(false);
  /** Dirección (sin dominio) de la página cargada */
  const current = useRef('/direct/inbox/');
  /** Cuándo cargó la página por última vez */
  const loadedAt = useRef(Date.now());

  /** Nada en vuelo en la página: ni pedidos ya mandados ni una carga que alguien espera */
  const idle = useCallback(() => !loaded.current.size && ![...pending.current.values()].some((p) => p.sent), []);
  const recycle = useCallback(() => {
    draining.current = false;
    loadedAt.current = Date.now();
    // lo que se mande ahora espera a la página nueva (no se inyecta en la que se va)
    readyRef.current = false;
    setReadyState(false);
    setUri(`https://www.instagram.com/direct/inbox/?r=${Date.now()}`);
  }, []);
  // instagram.com es una app web que va juntando memoria mientras queda abierta (en 8 h el WebView llegó a ~600 MB):
  // si pasó una hora desde que cargó y no hay nada en curso, se recarga sola (no se ve; PEN-07). Si a la hora y
  // media siempre hubo algo en curso, los pedidos nuevos esperan (ver `send`) y se recarga apenas terminan los otros
  useEffect(() => {
    const timer = setInterval(() => {
      if (!readyRef.current || AppState.currentState !== 'active') return;
      const age = Date.now() - loadedAt.current;
      if (age < RECYCLE_MS) return;
      if (!pending.current.size && idle()) return recycle();
      if (age >= RECYCLE_FORCE_MS) {
        draining.current = true;
        if (idle()) recycle();
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [idle, recycle]);

  // al salir de la cuenta la página escondida se desmonta: deja de estar lista y los pedidos en curso se cortan
  // (si no, al volver a entrar se inyectaban en una página en blanco y vencían a los 25 s)
  useEffect(() => {
    if (hasAccount) return;
    setReady(false);
    for (const [id, p] of pending.current) {
      clearTimeout(p.timer);
      p.reject(new IgError('login', t('ig.errors.noLogin')));
      pending.current.delete(id);
    }
  }, [hasAccount]);

  /** Manda un pedido a la página (cuando esté lista) y espera su respuesta por postMessage */
  const send = useCallback(
    <T,>(script: (id: string) => string, timeoutMs = 20000) =>
      new Promise<T>((resolve, reject) => {
        if (!hasAccount) return reject(new IgError('login', t('ig.errors.noLogin')));
        if (!web.current) return reject(new IgError('offline', t('ig.errors.loading')));
        const id = newId();
        const timer = setTimeout(() => {
          pending.current.delete(id);
          reject(new IgError('timeout', t('ig.errors.timeout')));
        }, timeoutMs);
        const entry: Pending = { resolve: resolve as (d: unknown) => void, reject, timer };
        pending.current.set(id, entry);
        // si la página está recargando, se espera hasta 15 s a que termine
        let start = Date.now();
        const go = () => {
          if (!pending.current.has(id)) return;
          if (draining.current) {
            // se espera a que terminen los que están en vuelo y se recargue (el tope de 15 s corre desde la recarga)
            if (readyRef.current && idle()) recycle();
            start = Date.now();
            return setTimeout(go, 300);
          }
          if (readyRef.current && web.current) {
            entry.sent = true;
            return web.current.injectJavaScript(script(id));
          }
          if (Date.now() - start > 15000) {
            pending.current.delete(id);
            clearTimeout(timer);
            return reject(new IgError('offline', t('ig.errors.loading')));
          }
          setTimeout(go, 300);
        };
        go();
      }),
    [hasAccount, idle, recycle],
  );

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: { igCall?: string; status: number; url?: string; text: string };
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (!msg.igCall) return;
    const p = pending.current.get(msg.igCall);
    if (!p) return;
    pending.current.delete(msg.igCall);
    clearTimeout(p.timer);
    if (msg.status === 0) return p.reject(new IgError('offline', t('ig.errors.offline')));
    // Sin sesión, instagram.com redirige al login o responde 401/403 con "login_required"
    if (msg.status === 401 || msg.status === 403 || /accounts\/login/.test(msg.url ?? '') || /login_required/.test(msg.text)) {
      return p.reject(new IgError('login', t('ig.errors.loggedOut'), msg.status));
    }
    try {
      const json = JSON.parse(msg.text);
      // se muestra lo que dijo Instagram (va también al registro de errores)
      if (msg.status >= 400 || json.status === 'fail') return p.reject(igFailure(json.message ?? gqlFailure(json) ?? undefined, msg.status));
      p.resolve(json);
    } catch {
      p.reject(igFailure(undefined, msg.status));
    }
  };

  /** Anota en `ig_last_error` qué falló (paso, motivo, lo que dijo Instagram) y deja seguir el error */
  const logged = useCallback(
    <T,>(step: string, run: Promise<T>) =>
      run.catch((e: unknown) => {
        const err = e instanceof IgError ? e : new IgError('http', e instanceof Error ? e.message : String(e));
        saveIgError(step, err.code, err.message, err.status);
        throw err;
      }),
    [],
  );

  const api = useMemo<IgApi>(
    () => ({
      get: (path) => logged(path, send((id) => callScript(id, path))),
      gql: <T,>(op: GqlOp, variables: Record<string, unknown>) =>
        logged(
          op,
          send<T>((id) => gqlScript(id, op, variables), 25000).then((json) => {
            // un 200 con errores adentro (o un cambio que no devolvió nada) es un error, no un "listo"
            const failed = gqlFailure(json, isMutation(op));
            if (failed !== null) throw igFailure(failed);
            return json;
          }),
        ),
      run: (body, timeoutMs) => logged('run', send((id) => runScript(id, body), timeoutMs)),
      goto: async (path, opts) => {
        // Si ya está en esa página no se recarga (salvo `full`); si no, carga completa (lo más confiable con Instagram)
        if (!opts?.full && readyRef.current && current.current.replace(/\?.*$/, '') === path) return;
        await new Promise<void>((resolve) => {
          // si la página nunca avisa que cargó, igual se sigue a los 20 s (no se traba la fila)
          const done = () => {
            clearTimeout(timer);
            loaded.current.delete(done);
            resolve();
          };
          const timer = setTimeout(done, 20000);
          // si otro `goto` pisó la dirección antes de que cargara, los dos siguen cuando carga la página nueva
          loaded.current.add(done);
          setUri(`https://www.instagram.com${path}?r=${Date.now()}`);
        });
      },
    }),
    [send, logged],
  );

  return (
    <IgContext.Provider value={api}>
      <IgReadyContext.Provider value={ready}>{children}</IgReadyContext.Provider>
      {account && (
        // Fuera de la pantalla, como la de X: si estuviera encima con opacidad 0 taparía cosas
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: width * 3, width, height }}>
          <WebView
            ref={web}
            source={{ uri }}
            injectedJavaScriptBeforeContentLoaded={STILL_SCRIPT}
            injectedJavaScript={STILL_SCRIPT}
            userAgent={CHROME_UA}
            domStorageEnabled
            thirdPartyCookiesEnabled
            sharedCookiesEnabled
            setSupportMultipleWindows={false}
            mediaPlaybackRequiresUserAction
            webviewDebuggingEnabled={__DEV__}
            onLoadEnd={(e) => {
              current.current = e.nativeEvent.url.replace(/^https:\/\/www\.instagram\.com/, '');
              loadedAt.current = Date.now();
              setReady(true);
              draining.current = false;
              for (const done of [...loaded.current]) done();
            }}
            onLoadStart={() => {
              setReady(false);
              // lo que ya estaba corriendo en la página que se va no va a contestar: se avisa ya (no a los 25 s)
              for (const [id, p] of pending.current) {
                if (!p.sent) continue;
                pending.current.delete(id);
                clearTimeout(p.timer);
                p.reject(new IgError('offline', igReloaded()));
              }
            }}
            onMessage={onMessage}
            style={{ width, height }}
          />
        </View>
      )}
    </IgContext.Provider>
  );
}
