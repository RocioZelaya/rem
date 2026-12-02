import type { XToggle } from './types';

/**
 * Scripts que corren DENTRO de x.com (WebView oculta con la sesión de la usuaria).
 * Leen el HTML de la página: si X cambia sus data-testid, se arreglan acá en SELECTORS.
 * En nov 2026 x.com estrenó una web nueva (TanStack + Relay, "xds") SIN data-testid: los botones se
 * reconocen por `data-engagement-action` y `aria-pressed`. Los selectores viejos quedan como segunda opción.
 */
export const SELECTORS = {
  /** el artículo de la web vieja tenía data-testid; el de la nueva es un <article> pelado */
  tweet: 'article',
  cell: '[data-testid="cellInnerDiv"]',
  userName: '[data-testid="User-Name"]',
  text: '[data-testid="tweetText"]',
  social: '[data-testid="socialContext"]',
  promoted: '[data-testid="placementTracking"]',
  reply: '[data-testid="reply"]',
  // Exactos: con "$=" el de like también encontraba "unlike" (y retweet a "unretweet")
  like: '[data-testid="like"]',
  unlike: '[data-testid="unlike"]',
  retweet: '[data-testid="retweet"]',
  unretweet: '[data-testid="unretweet"]',
  bookmark: '[data-testid="bookmark"]',
  unbookmark: '[data-testid="removeBookmark"]',
  retweetConfirm: '[data-testid="retweetConfirm"]',
  unretweetConfirm: '[data-testid="unretweetConfirm"]',
  /** editor de la web vieja (contenteditable) o de la nueva (textarea adentro del diálogo) */
  composer: '[data-testid^="tweetTextarea_0"], [role="dialog"] textarea, form textarea',
  postButton: '[data-testid="tweetButton"], [data-testid="tweetButtonInline"]',
  photo: '[data-testid="tweetPhoto"], [data-engagement-action="media"]',
  card: '[data-testid="card.wrapper"]',
  avatar: 'img[src*="profile_images"]',
  /** El tweet citado es un bloque clickeable adentro del artículo */
  quote: 'div[role="link"]',
  profileLink: 'a[data-testid="AppTabBar_Profile_Link"], a[data-testid="DashButton_ProfileIcon_Link"]',
  logoutConfirm: '[data-testid="confirmationSheetConfirm"]',
  /** texto del tweet en la web nueva (el nombre y los contadores no tienen dir="auto") */
  textNew: 'div[dir="auto"]',
} as const;

/**
 * Helpers comunes: espera de elementos, parseo de un artículo y respuesta a la app.
 * Se exporta para poder probar `parse` contra HTML de ejemplo.
 */
export const PRELUDE = `
var S = ${JSON.stringify(SELECTORS)};
/** Qué vio la página (operaciones capturadas, dirección): viaja con cada respuesta para el último error (X-20) */
function diag() {
  var ops = (window.__remJson || []).map(function (r) { return r.op; });
  var ssr = (window.__remSsr || []).length;
  return { ops: ops.slice(-30), ssr: ssr, url: location.href };
}
function send(o) { o.diag = diag(); window.ReactNativeWebView.postMessage(JSON.stringify(o)); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
async function waitFor(fn, ms) {
  var end = Date.now() + ms;
  while (Date.now() < end) { var v = fn(); if (v) return v; await sleep(250); }
  return null;
}
/** Datos que la web nueva deja en la página (viewerId y viewerScreenName de la sesión) */
function initialData() { var d = window.__INITIAL_DATA__; return d && typeof d === 'object' ? d : null; }
function hasCookie(name) { return new RegExp('(^|;\\\\s*)' + name + '=').test(document.cookie); }
/** Señales de sesión abierta: la web nueva dice quién sos; la vieja tenía el link a tu perfil; la cookie twid queda en las dos */
function loggedIn() {
  var d = initialData();
  if (d && d.viewerId) return true;
  if (hasCookie('twid')) return true;
  return !!document.querySelector('[data-testid="AppTabBar_Profile_Link"], [data-testid="DashButton_ProfileIcon_Link"], [data-testid="SideNav_AccountSwitcher_Button"]');
}
// sin sesión, X manda al login o muestra su portada ("See what's happening", con botones para entrar).
// Se combinan señales: si X cambia sus botones, no da un falso "iniciá sesión" (X-20)
function needsLogin() {
  if (/\\/(i\\/flow\\/login|login|i\\/flow\\/signup)/.test(location.pathname)) return true;
  var d = initialData();
  if (d && 'viewerId' in d && !d.viewerId && !hasCookie('twid')) return true;
  if (loggedIn()) return false;
  return !!document.querySelector('[data-testid="loginButton"], [data-testid="signupButton"], a[href="/login"], a[href^="/i/flow/login"], a[href^="/i/flow/signup"]');
}
function btnText(b) { return b ? (b.innerText || b.textContent || '').trim() : ''; }
function countOf(b) {
  if (!b) return undefined;
  var m = (b.getAttribute('aria-label') || '').match(/\\d[\\d.,]*/);
  return m ? Number(m[0].replace(/[.,]/g, '')) : undefined;
}
function inside(box, el) { return !!box && box.contains(el); }
/** Primer elemento que coincide y no está dentro del tweet citado */
function own(root, sel, box) {
  var els = root.querySelectorAll(sel);
  for (var i = 0; i < els.length; i++) if (!inside(box, els[i])) return els[i];
  return null;
}
/**
 * El bloque del tweet citado. Web vieja: el que contiene el segundo nombre de usuario.
 * Web nueva (nov 2026, sin data-testid): la cita es un <article> adentro del artículo.
 */
function quoteBox(a) {
  var names = a.querySelectorAll(S.userName);
  if (names.length >= 2) {
    var box = names[1].closest(S.quote);
    return box && a.contains(box) && !box.contains(names[0]) ? box : null;
  }
  var inner = a.querySelector('article');
  return inner && inner !== a ? inner : null;
}
/** Ids de los tweets del bloque de la cita (en la web nueva su link "tapa" queda afuera del bloque) */
function quotedIds(box) {
  var ids = {};
  if (box) box.querySelectorAll('a[href*="/status/"]').forEach(function (l) { var x = idFrom(l.getAttribute('href')); if (x) ids[x] = 1; });
  return ids;
}
function bigger(u) { return /name=/.test(u) ? u.replace(/name=\\w+/, 'name=medium') : u; }
/** Fotos, miniaturas de video y de tarjetas de links (sin las del tweet citado, salvo que root sea la cita) */
function mediaOf(root, box) {
  var out = [];
  function add(u) { if (u && /pbs\\.twimg\\.com/.test(u) && out.indexOf(bigger(u)) === -1) out.push(bigger(u)); }
  root.querySelectorAll(S.photo).forEach(function (p) {
    if (inside(box, p)) return;
    var img = p.querySelector('img');
    if (img && img.src) add(img.src);
    else {
      var bg = p.querySelector('[style*="background-image"]');
      var m = bg && bg.getAttribute('style').match(/url\\(["']?([^"')]+)/);
      if (m) add(m[1]);
    }
  });
  root.querySelectorAll('video').forEach(function (v) { if (!inside(box, v)) add(v.getAttribute('poster')); });
  root.querySelectorAll(S.card + ' img').forEach(function (i) { if (!inside(box, i)) add(i.src); });
  // X deja hasta 20 fotos por post (nov 2026): se leen todas
  return out;
}
/** Fotos que todavía no cargaron (X las pone recién cuando el artículo entra en pantalla) */
function pendingMedia(a) {
  var ps = a.querySelectorAll(S.photo);
  for (var i = 0; i < ps.length; i++) {
    var img = ps[i].querySelector('img');
    if (!img || !/pbs\\.twimg\\.com/.test(img.src || '')) return true;
  }
  return false;
}
function userOf(un) {
  var parts = un ? un.innerText.split('\\n').map(function (x) { return x.trim(); }).filter(Boolean) : [];
  var handle = (parts.find(function (x) { return x.charAt(0) === '@'; }) || '').slice(1);
  return { name: parts[0] || handle, handle: handle };
}
function idFrom(href) { var m = (href || '').match(/status\\/(\\d+)/); return m ? m[1] : null; }
function parseQuote(box) {
  if (!box) return null;
  var un = box.querySelector(S.userName);
  var u = un ? userOf(un) : authorNew(box, null);
  var time = box.querySelector('time');
  var link = box.querySelector('a[href*="/status/"]');
  var id = idFrom(link && link.href) || idFrom(time && time.closest('a') && time.closest('a').href);
  var av = box.querySelector(S.avatar);
  var textEl = box.querySelector(S.text) || box.querySelector(S.textNew);
  return {
    id: id,
    url: id ? 'https://x.com/' + (u.handle || 'i') + '/status/' + id : null,
    name: u.name,
    handle: u.handle,
    avatar: av ? av.src : null,
    text: textEl ? textEl.innerText : '',
    time: time ? time.getAttribute('datetime') : null,
    media: mediaOf(box, null),
  };
}
/** El link al tweet del artículo: el de la hora (<time> en la web vieja, "20h" pelado en la nueva) */
function statusLink(a, box) {
  var time = own(a, 'time', box);
  var l = time && time.closest('a');
  if (l) return l;
  // en la web nueva la tarjeta de la cita tiene un link propio afuera de su <article>: se saltea por id
  // (antes se tomaba ese y el tweet con cita "no se encontraba": el like fallaba, X-06)
  var q = quotedIds(box);
  var links = a.querySelectorAll('a[href*="/status/"]');
  for (var i = 0; i < links.length; i++) {
    var h = (links[i].getAttribute('href') || '').split('?')[0];
    if (!inside(box, links[i]) && /\\/status\\/\\d+\\/?$/.test(h) && !q[idFrom(h)]) return links[i];
  }
  return null;
}
/** Fecha desde el id del tweet (la web nueva ya no tiene <time datetime>) */
function snowTime(id) {
  var ms = Math.floor(Number(id) / 4194304) + 1288834974657;
  return isFinite(ms) && ms > 1288834974657 ? new Date(ms).toISOString() : null;
}
/** Autor en la web nueva: los links al perfil del encabezado (nombre y @usuario) */
function authorNew(a, box) {
  var name = '', handle = '';
  var links = a.querySelectorAll('a[href^="/"]');
  for (var i = 0; i < links.length && !handle; i++) {
    if (inside(box, links[i])) continue;
    var h = links[i].getAttribute('href') || '';
    if (!/^\\/\\w{1,15}$/.test(h)) continue;
    var tx = (links[i].innerText || '').trim();
    if (tx.charAt(0) === '@') handle = tx.slice(1);
    else if (tx && !name) name = tx;
  }
  return { name: name || handle, handle: handle };
}
/** Botón de una acción (reply, retweet, like, bookmark): web nueva por data-engagement-action, vieja por data-testid */
function act(a, kind) {
  var n = a.querySelector('[data-engagement-action="' + kind + '"]');
  if (n) return n.matches('button, a') ? n : n.querySelector('button, a') || n;
  if (kind === 'reply') return a.querySelector(S.reply);
  if (kind === 'retweet') return a.querySelector(S.unretweet) || a.querySelector(S.retweet);
  if (kind === 'like') return a.querySelector(S.unlike) || a.querySelector(S.like);
  if (kind === 'bookmark') return a.querySelector(S.unbookmark) || a.querySelector(S.bookmark);
  return null;
}
/** Si la acción ya está hecha (like puesto, retwitteado, guardado) */
function isOn(a, kind) {
  var b = act(a, kind);
  if (!b) return false;
  var p = b.getAttribute('aria-pressed');
  if (p !== null) return p === 'true';
  var tid = b.getAttribute('data-testid');
  return tid === 'unlike' || tid === 'unretweet' || tid === 'removeBookmark';
}
function parse(a) {
  var box = quoteBox(a);
  var link = statusLink(a, box);
  var url = link ? link.href : '';
  var id = idFrom(url);
  if (!id) return null;
  var cell = a.closest(S.cell);
  if (cell && cell.querySelector(S.promoted)) return null;
  var un = own(a, S.userName, box);
  var u = un ? userOf(un) : authorNew(a, box);
  var av = own(a, S.avatar, box);
  var textEl = own(a, S.text, box) || own(a, S.textNew, box);
  var social = a.querySelector(S.social);
  var time = own(a, 'time', box);
  var rb = act(a, 'reply'), tb = act(a, 'retweet'), lb = act(a, 'like');
  return {
    id: id,
    url: url,
    name: u.name,
    handle: u.handle,
    avatar: av ? av.src : null,
    text: textEl ? textEl.innerText : '',
    time: time ? time.getAttribute('datetime') : snowTime(id),
    media: mediaOf(a, box),
    hasVideo: !!own(a, 'video', box),
    social: social ? social.innerText : null,
    quoted: parseQuote(box),
    // el número exacto está en el aria-label ("1234 Me gusta"); el texto del botón viene abreviado
    replyCount: countOf(rb),
    retweetCount: countOf(tb),
    likeCount: countOf(lb),
    replies: btnText(rb),
    retweets: btnText(tb),
    likes: btnText(lb),
    liked: isOn(a, 'like'),
    retweeted: isOn(a, 'retweet'),
    bookmarked: isOn(a, 'bookmark'),
  };
}
/**
 * El artículo de un tweet (no el de su cita, que en la web nueva también es un <article>).
 * Respaldo: cualquier link propio del tweet (/analytics, /photo/N, responder con in_reply_to).
 */
function focal(id) {
  var arts = Array.prototype.filter.call(document.querySelectorAll(S.tweet), function (a) {
    return !(a.parentElement && a.parentElement.closest(S.tweet));
  });
  for (var i = 0; i < arts.length; i++) {
    var l = statusLink(arts[i], quoteBox(arts[i]));
    if (l && idFrom(l.href) === String(id)) return arts[i];
  }
  var mine = new RegExp('/status/' + id + '(/(analytics|photo/[0-9]+|video/[0-9]+))?/?$|in_reply_to=' + id + '(&|$)');
  for (var j = 0; j < arts.length; j++) {
    var box = quoteBox(arts[j]);
    // el tweet citado no es "este" artículo (su tarjeta tiene un link afuera de su <article>)
    if (quotedIds(box)[id]) continue;
    var ls = arts[j].querySelectorAll('a[href]');
    for (var k = 0; k < ls.length; k++) if (!inside(box, ls[k]) && mine.test(ls[k].getAttribute('href') || '')) return arts[j];
  }
  return null;
}
/** Tu usuario según la respuesta viewerQuery que pidió la página (nombre y foto) */
function viewerUser() {
  var l = window.__remJson || [];
  for (var i = l.length - 1; i >= 0; i--) {
    if (!/^viewer/i.test(l[i].op)) continue;
    try { var u = JSON.parse(l[i].text).data.viewer.user_results.result; if (u) return u; } catch (e) {}
  }
  return null;
}
/** Cuenta con la sesión abierta: de los datos de la página (web nueva o vieja) o del link al perfil */
function whoAmI() {
  var d = initialData();
  if (d && d.viewerScreenName) {
    var v = viewerUser();
    return { handle: d.viewerScreenName, name: (v && v.core && v.core.name) || d.viewerScreenName, avatar: (v && v.avatar && v.avatar.image_url) || null, uid: d.viewerId ? String(d.viewerId) : null };
  }
  try {
    var st = window.__INITIAL_STATE__;
    var uid = st && st.session && st.session.user_id;
    var u = uid && st.entities && st.entities.users && st.entities.users.entities && st.entities.users.entities[uid];
    if (u && u.screen_name) return { handle: u.screen_name, name: u.name || u.screen_name, avatar: u.profile_image_url_https || null, uid: uid };
  } catch (e) {}
  var a = document.querySelector(S.profileLink);
  var h = a && (a.getAttribute('href') || '').replace(/^\\//, '').split(/[/?]/)[0];
  var img = a && a.querySelector('img');
  var tw = (document.cookie.match(/twid="?u(?:%3D|=)(\\d+)/) || [])[1] || null;
  if (h) return { handle: h, name: h, avatar: img ? img.src : null, uid: tw };
  return tw ? { handle: null, name: null, avatar: null, uid: tw } : null;
}
/**
 * Si React ya conectó el elemento. La web nueva llega armada del servidor y React la "hidrata" después:
 * un toque antes de eso no hace nada (pasaba en la WebView oculta, que corre el script apenas carga).
 */
function hydrated(el) {
  if (!el) return false;
  var ks = Object.keys(el);
  for (var i = 0; i < ks.length; i++) if (ks[i].indexOf('__reactProps') === 0 || ks[i].indexOf('__reactFiber') === 0) return true;
  return false;
}
/** Si X contestó sin errores un pedido de esa familia después de \`since\` (ms): la acción quedó hecha en el servidor */
function answered(re, since) {
  var l = window.__remJson || [];
  for (var i = 0; i < l.length; i++) if ((l[i].at || 0) >= since && re.test(l[i].op) && !/"errors"\\s*:/.test(l[i].text)) return true;
  return false;
}
/** Toque "de verdad": X a veces ignora un click() suelto */
function tap(el, still) {
  // en un menú abierto no se mueve la página: X lo cierra
  if (!still) el.scrollIntoView({ block: 'center' });
  var r = el.getBoundingClientRect();
  var o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
  var P = window.PointerEvent || MouseEvent;
  el.dispatchEvent(new P('pointerdown', Object.assign({ pointerType: 'touch', isPrimary: true }, o)));
  el.dispatchEvent(new MouseEvent('mousedown', o));
  el.dispatchEvent(new P('pointerup', Object.assign({ pointerType: 'touch', isPrimary: true }, o)));
  el.dispatchEvent(new MouseEvent('mouseup', o));
  el.click();
}
`;

const wrap = (cmdId: string, body: string) => `
(function () {
  // la WebView arranca en about:blank y el script también corría ahí: document.cookie tiraba
  // "Access is denied" y el pedido fallaba al instante. Solo en x.com (la página real lo vuelve a correr)
  if (!/^https?:$/.test(location.protocol) || !/(^|[.])(x|twitter)[.]com$/.test(location.hostname)) return;
  ${PRELUDE}
  (async function () {
    try {
      if (needsLogin()) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'login' });
      ${body}
    } catch (e) {
      send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: String(e && e.message || e) });
    }
  })();
})();
true;`;

/**
 * Familias de operaciones GraphQL de x.com. Se reconocen por patrón y no por nombre exacto:
 * X les cambia el nombre (Bookmarks → BookmarkTimeline, HomeLatestTimeline → HomeLatestTimelineQuery…).
 */
export const OPS = {
  home: /^Home\w*Timeline/,
  thread: /^(TweetDetail|TweetResultByRestId)/,
  user: /^UserBy(ScreenName|RestId)/,
  userTweets: /^User(?!By)\w*(Tweets|Timeline)\w*$/,
  bookmarks: /^Bookmark(s|\w*Timeline\w*)$/,
} as const;

/** Token público de la web de x.com (el mismo para todos; si X lo cambia, se busca en su JS) */
export const DEFAULT_BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

/** queryId conocidos (nov 2026); si X los cambia, se buscan en su JS (X-20) */
export const KNOWN_QUERY_IDS: Record<string, string> = {
  UserRepostsTimeline: 's-08KN9u1oPAAZa_9xYT8w',
  TweetDetail: '51klIPwUk-0m5kKRAti89A',
};

/**
 * Variables del TweetDetail que arma la página del tweet (nov 2026), sin el id: de respaldo, si la página
 * no dijo cuál pidió. Las `__relay_internal__pv__…` son las que manda la web nueva.
 */
export const TWEET_DETAIL_VARS = {
  __relay_internal__pv__liveeventpostcontextenabledrelayprovider: true,
  __relay_internal__pv__postctafetchenabledrelayprovider: true,
  __relay_internal__pv__replydownvoteenabledrelayprovider: false,
  __relay_internal__pv__sportspostcontextenabledrelayprovider: true,
  __relay_internal__pv__timelineuserbioautotranslationrelayprovider: true,
  __relay_internal__pv__xclientsfeaturesappviewerisloggedinrelayprovider: true,
  __relay_internal__pv__xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider: true,
  __relay_internal__pv__xclientsfeaturestranslationnoteautotranslationenabledrelayprovider: true,
  __relay_internal__pv__xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider: true,
  rankingMode: null,
  referrer: null,
  withFocalTweet: true,
};

/**
 * Antes de que cargue x.com: escucha las respuestas JSON que la página pide para sí misma
 * (todas las de /graphql/) y las guarda en window.__remJson para los scripts de abajo.
 * Acepta fetch con string, URL o Request y XHR de texto, json, blob o arraybuffer.
 * También guarda los <script> del HTML que traen respuestas armadas en el servidor (window.__remSsr).
 */
export const INTERCEPT = `
(function () {
  if (window.__remJson) return;
  window.__remJson = [];
  window.__remSsr = [];
  var OP = /\\/graphql\\/[\\w-]+\\/(\\w+)(?:\\?|$)/;
  function keep(url, text) {
    var m = OP.exec(String(url || ''));
    if (!m || !text || typeof text !== 'string') return;
    window.__remJson.push({ op: m[1], text: text, url: String(url), at: Date.now() });
    if (window.__remJson.length > 80) window.__remJson.shift();
  }
  function urlOf(input) {
    if (typeof input === 'string') return input;
    if (!input) return '';
    return input.url || input.href || String(input);
  }
  var open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__remUrl = urlOf(url);
    this.addEventListener('load', function () {
      try {
        var u = this.__remUrl, rt = this.responseType;
        if (!OP.test(u)) return;
        if (rt === '' || rt === 'text') keep(u, this.responseText);
        else if (rt === 'json') keep(u, JSON.stringify(this.response));
        else if (rt === 'blob' && this.response && this.response.text) this.response.text().then(function (t) { keep(u, t); });
        else if (rt === 'arraybuffer' && this.response) keep(u, new TextDecoder().decode(this.response));
      } catch (e) {}
    });
    return open.apply(this, arguments);
  };
  var f = window.fetch;
  if (f) window.fetch = function (input, init) {
    var url = urlOf(input);
    return f.apply(this, arguments).then(function (res) {
      try { if (OP.test(url)) res.clone().text().then(function (t) { keep(url, t); }); } catch (e) {}
      return res;
    });
  };
  // respuestas armadas en el servidor: llegan como <script> en el HTML y la página las borra después de usarlas.
  // Se guarda el NODO, no su texto: x.com los transmite de a pedazos y al aparecer el <script> su texto
  // puede estar a medias (el TweetDetail quedaba cortado y el hilo salía sin respuestas, v3.23). El texto
  // se lee al usarlo; un nodo borrado lo conserva
  try {
    new MutationObserver(function (list) {
      list.forEach(function (m) {
        m.addedNodes.forEach(function (n) {
          if (n.tagName === 'SCRIPT' && !n.src) window.__remSsr.push(n);
        });
      });
    }).observe(document, { childList: true, subtree: true });
  } catch (e) {}
})();
true;`;

/** Lo capturado de una familia de operaciones, de la red y del HTML de la página */
export const JSON_HELPERS = `
function captured(re) { return (window.__remJson || []).filter(function (r) { return re.test(r.op); }); }
function countIn(list) { var n = 0; list.forEach(function (r) { n += (r.text.match(/"tweet_results"/g) || []).length; }); return n; }
function ssrTexts() {
  var out = [];
  function add(t) { if (t && t.indexOf('Result.Ok') !== -1 && out.indexOf(t) === -1) out.push(t); }
  // nodos (lo guarda INTERCEPT) o textos (pruebas): el texto se lee ahora, ya completo
  (window.__remSsr || []).forEach(function (n) { add(typeof n === 'string' ? n : n && n.textContent); });
  document.querySelectorAll('script:not([src])').forEach(function (s) { add(s.textContent || ''); });
  return out;
}
/** Si el string de JS que empieza en i (después de la comilla) termina: uno cortado todavía se está transmitiendo */
function closedAt(s, i) {
  for (var j = i; j < s.length; j++) { var c = s.charCodeAt(j); if (c === 92) j++; else if (c === 34) return true; }
  return false;
}
/**
 * Pedidos armados en el servidor que ya trajeron su respuesta COMPLETA (el nombre llega antes que el
 * resultado, y el resultado puede llegar a medias mientras x.com transmite la página)
 */
function ssrNames(texts) {
  var all = (texts || ssrTexts()).join('\\n'), byId = {}, done = {}, m;
  var nameRe = /requestId:(\\d+),key:"(?:[^"\\\\]|\\\\.)*",name:"(\\w+)"/g;
  while ((m = nameRe.exec(all))) byId[m[1]] = m[2];
  var okRe = /requestId:(\\d+),key:"(?:[^"\\\\]|\\\\.)*",result:(?:\\$R\\[\\d+\\]=)?\\{kind:"Result\\.Ok",value:"/g;
  while ((m = okRe.exec(all))) if (closedAt(all, m.index + m[0].length)) done[m[1]] = 1;
  return Object.keys(done).map(function (id) { return byId[id]; }).filter(Boolean);
}
function ssrHas(re) { return ssrNames().some(function (n) { return re.test(n); }); }
/** El HTML de la página otra vez (si los <script> ya se borraron): trae las respuestas armadas en el servidor */
async function pageHtml() {
  try { var r = await fetch(location.href, { credentials: 'include' }); return r.ok ? await r.text() : ''; } catch (e) { return ''; }
}
/** La misma dirección sin cursor (la primera página) */
function noCursor(u) {
  try {
    var parts = u.split('?'); var p = new URLSearchParams(parts[1] || '');
    var v = JSON.parse(p.get('variables') || '{}'); delete v.cursor;
    p.set('variables', JSON.stringify(v));
    return parts[0] + '?' + p.toString();
  } catch (e) { return u; }
}
/** Lo armado en el servidor de ahora (pudo llegar más mientras tanto) más lo que se juntó antes */
function fresh(list) {
  var now = ssrTexts();
  list.forEach(function (t) { if (now.indexOf(t) === -1) now.push(t); });
  return now;
}
function slim(list) { return list.map(function (r) { return { op: r.op, text: r.text, url: r.url }; }); }
`;

/** Busca en el JS ya cargado de x.com (token y queryId cambian con cada versión de su web) */
const JS_SCAN = `
async function scanJs(re, max) {
  var srcs = Array.from(document.scripts).map(function (s) { return s.src; }).filter(Boolean);
  performance.getEntriesByType('resource').forEach(function (e) { if (/\\.js(\\?|$)/.test(e.name) && srcs.indexOf(e.name) === -1) srcs.push(e.name); });
  srcs = srcs.filter(function (s) { return /twimg\\.com|x\\.com/.test(s); });
  // primero los principales (main/entry/vendor), después el resto
  srcs.sort(function (a, b) { return (/main|entry|vendor/.test(b) ? 1 : 0) - (/main|entry|vendor/.test(a) ? 1 : 0); });
  for (var i = 0; i < srcs.length && i < (max || 60); i++) {
    try { var js = await (await fetch(srcs[i])).text(); var m = js.match(re); if (m) return m[1] || m[2]; } catch (e) {}
  }
  return null;
}
function findQueryId(op) {
  return scanJs(new RegExp('(?:id:[\`"]([\\\\w-]+)[\`"],metadata:\\\\{\\\\},name:[\`"]' + op + '[\`"]|queryId:"([\\\\w-]+)",operationName:"' + op + '")'), 80)
    .then(function (x) { return x; });
}
`;

/**
 * Encabezados para pedirle a x.com lo mismo que pide su web: la cookie ct0 de la sesión y el token
 * público de su app (el conocido, o el que aparezca en su JS). Deja `bearer` y `H` definidos.
 */
const apiHeaders = (cmdId: string, knownBearer: string | null) => `
    ${JS_SCAN}
    var ct0 = (document.cookie.match(/ct0=([^;]+)/) || [])[1];
    if (!ct0) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'no encontré la sesión de x.com' });
    var bearer = ${JSON.stringify(knownBearer)};
    if (!bearer) bearer = await scanJs(/["\`](AAAAAAAAAAAAAAAAAAAAA[^"\`]+)["\`]/, 40);
    if (!bearer) bearer = ${JSON.stringify(DEFAULT_BEARER)};
    var H = { authorization: 'Bearer ' + decodeURIComponent(bearer), 'x-csrf-token': ct0, 'x-twitter-auth-type': 'OAuth2Session', 'x-twitter-active-user': 'yes', 'x-twitter-client-language': 'es' };
`;

/**
 * Inicio: espera las respuestas JSON de x.com (rápido, con fotos y contadores) y hace scroll
 * solo si hacen falta más. Mientras tanto también lee el HTML: si X cambió su JSON y no se entiende,
 * quedan esos tweets (X-20). Si a los 8 s no llegó ningún JSON, lee solo el HTML.
 */
export const feedScript = (cmdId: string, limit: number) =>
  wrap(
    cmdId,
    `
    ${JSON_HELPERS}
    var HOME = ${OPS.home.toString()};
    await waitFor(function () { return captured(HOME).length || document.querySelector(S.tweet) || needsLogin(); }, 15000);
    if (needsLogin()) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'login' });
    var me = whoAmI();
    var seen = {}; var tries = {}; var out = [];
    function readHtml(force) {
      document.querySelectorAll(S.tweet).forEach(function (a) {
        var t = parse(a);
        if (!t || seen[t.id]) return;
        tries[t.id] = (tries[t.id] || 0) + 1;
        if (!force && pendingMedia(a) && tries[t.id] < 4) return;
        seen[t.id] = 1; out.push(t);
      });
    }
    var first = await waitFor(function () { return captured(HOME).length; }, 8000);
    if (first) {
      // con más tweets pedidos (X-21: se sacan los ya vistos) hay más páginas que bajar
      var end = Date.now() + (${limit} > 40 ? 18000 : 12000); var pages = captured(HOME).length;
      readHtml(false);
      while (countIn(captured(HOME)) < ${limit} && Date.now() < end) {
        window.scrollTo(0, document.body.scrollHeight);
        await waitFor(function () { return captured(HOME).length > pages; }, 4000);
        readHtml(false);
        if (captured(HOME).length === pages) break;
        pages = captured(HOME).length;
      }
      readHtml(true);
      return send({ cmdId: ${JSON.stringify(cmdId)}, ok: true, data: { json: slim(captured(HOME)), tweets: out.slice(0, ${limit}), me: whoAmI() || me } });
    }
    var end2 = Date.now() + 20000; var still = 0;
    while (out.length < ${limit} && Date.now() < end2 && still < 6) {
      var before = out.length;
      readHtml(false);
      still = out.length === before ? still + 1 : 0;
      window.scrollBy(0, window.innerHeight * 0.9);
      await sleep(900);
    }
    // sin tweets y sin cuenta visible: la sesión se cerró (X a veces muestra su portada en vez del login)
    if (!out.length && !me && !loggedIn()) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'login' });
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: true, data: { json: slim(captured(HOME)), tweets: out.slice(0, ${limit}), me: me } });
  `,
  );

/** Quién tiene la sesión abierta (para confirmar la cuenta después del login) */
export const accountScript = (cmdId: string) =>
  wrap(
    cmdId,
    `
    var me = await waitFor(function () { var w = whoAmI(); return w && w.handle ? w : null; }, 12000);
    // la foto llega con viewerQuery, un poco después
    if (me && !me.avatar) { await waitFor(function () { var w = whoAmI(); return w && w.avatar; }, 4000); me = whoAmI() || me; }
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: true, data: me || whoAmI() });
  `,
  );

/** En x.com/i/user/<id> X redirige al perfil: el usuario sale de la dirección */
export const handleFromUrlScript = (cmdId: string) =>
  wrap(
    cmdId,
    `
    var h = await waitFor(function () { var p = location.pathname.split('/')[1]; return p && p !== 'i' ? p : null; }, 12000);
    var img = document.querySelector('a[href$="/photo"] img');
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: !!h, data: { handle: h, name: h, avatar: img ? img.src : null }, error: h ? undefined : 'sin usuario' });
  `,
  );

/**
 * El tweet y sus respuestas, desde la página del tweet: el JSON que pide la página, el que viene
 * armado en su HTML o, si no hay ninguno, leyendo los artículos.
 */
export const threadScript = (cmdId: string, tweetId: string, limit = 20) =>
  wrap(
    cmdId,
    `
    ${JSON_HELPERS}
    var TH = ${OPS.thread.toString()};
    var TD = /^TweetDetail/;
    var id = ${JSON.stringify(tweetId)};
    // Las respuestas vienen en TweetDetail (de la red o armado en el HTML, con su resultado Result.Ok).
    // El tweet solo (TweetResultByRestId) suele llegar antes y NO alcanza: se espera el hilo, bajando la
    // página para que x.com lo pida si no vino armado.
    function detailReady() { return captured(TD).length || ssrHas(TD); }
    var extra = [];
    var got = false, end = Date.now() + 12000;
    while (Date.now() < end) {
      if (detailReady()) { got = true; break; }
      if (needsLogin()) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'login' });
      window.scrollBy(0, window.innerHeight);
      await sleep(400);
    }
    // en la WebView oculta x.com a veces no termina de mandar el hilo: se vuelve a pedir la página, que lo
    // trae armado. Cuenta la respuesta (Result.Ok), no solo el nombre del pedido
    if (!got) {
      var html = await pageHtml();
      if (ssrNames([html]).some(function (n) { return TH.test(n); })) extra.push(html);
    }
    if (got || extra.length || captured(TH).length || ssrHas(TH)) {
      // también el artículo: si X cambió su JSON y no se entiende, queda el tweet leído de la página
      var f = await waitFor(function () { var m = focal(id); return m && !pendingMedia(m) ? m : null; }, 4000) || focal(id);
      return send({ cmdId: ${JSON.stringify(cmdId)}, ok: true, data: { json: slim(captured(TH)), ssr: fresh(extra), tweet: f ? parse(f) : null, replies: [] } });
    }
    var main = await waitFor(function () { return focal(id); }, 10000);
    if (!main) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'no encontré el tweet' });
    await waitFor(function () { var m = focal(id); return m && !pendingMedia(m); }, 2500);
    var seen = {}; seen[id] = 1; var replies = []; var end = Date.now() + 10000;
    while (replies.length < ${limit} && Date.now() < end) {
      document.querySelectorAll(S.tweet).forEach(function (a) {
        var t = parse(a);
        if (t && !seen[t.id]) { seen[t.id] = 1; replies.push(t); }
      });
      window.scrollBy(0, window.innerHeight);
      await sleep(800);
    }
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: true, data: { json: [], ssr: [], tweet: parse(focal(id) || main), replies: replies.slice(0, ${limit}) } });
  `,
  );

/**
 * Páginas siguientes de un hilo: el mismo TweetDetail que pide x.com al bajar, con el cursor de abajo
 * (Bottom / ShowMore…). Sigue de a una hasta `maxPages` y corta en la primera que trae respuestas
 * (x.com a veces manda páginas vacías con otro cursor, como la web cuando sigue cargando).
 * Sin cursor (null) pide la primera página: el hilo entero cuando la página del tweet no lo trajo.
 */
export const threadMoreScript = (cmdId: string, url: string, cursor: string | null, knownBearer: string | null, maxPages = 3) =>
  wrap(
    cmdId,
    `
    ${apiHeaders(cmdId, knownBearer)}
    function setCursor(u, c) {
      var parts = u.split('?'); var p = new URLSearchParams(parts[1] || '');
      var v = JSON.parse(p.get('variables') || '{}'); if (c) v.cursor = c; else delete v.cursor;
      p.set('variables', JSON.stringify(v));
      return parts[0] + '?' + p.toString();
    }
    function nextCursor(t) {
      var m = t.match(/"cursor_?[tT]ype":"(?:Bottom|ShowMore\\w*)","value":"([^"]+)"/) || t.match(/"value":"([^"]+)","cursor_?[tT]ype":"(?:Bottom|ShowMore\\w*)"/);
      return m ? m[1] : null;
    }
    var url = ${JSON.stringify(url)}, cur = ${JSON.stringify(cursor)}, texts = [];
    for (var p = 0; p < ${maxPages}; p++) {
      var r = await fetch(setCursor(url, cur), { headers: H, credentials: 'include' });
      if (r.status === 401) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'login' });
      if (!r.ok) { if (!texts.length) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'X respondió ' + r.status }); break; }
      var t = await r.text();
      texts.push(t);
      var next = nextCursor(t);
      if (/"entry_?[iI]d":"conversationthread-/.test(t) || !next || next === cur) break;
      cur = next;
    }
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: true, data: { bearer: bearer, texts: texts } });
  `,
  );

/** Qué botón tocar para cada acción y en qué estado queda cuando X la confirma */
const TOGGLES: Record<XToggle, { kind: 'like' | 'retweet' | 'bookmark'; on: boolean }> = {
  like: { kind: 'like', on: true },
  unlike: { kind: 'like', on: false },
  retweet: { kind: 'retweet', on: true },
  unretweet: { kind: 'retweet', on: false },
  bookmark: { kind: 'bookmark', on: true },
  unbookmark: { kind: 'bookmark', on: false },
};

/**
 * El pedido que hace x.com al confirmar cada acción (visto en vivo, nov 2026: FavoriteTweet,
 * likeButtonControlUnfavoriteMutation, CreateRetweet, retweetButtonUnretweetMutation, BookmarkAdd, BookmarkDelete).
 * Por familia, por si les cambia el nombre (X-20).
 */
export const MUTATIONS: Record<XToggle, RegExp> = {
  like: /^(FavoriteTweet|CreateLike|LikeTweet)$|^(?!.*(unfavorite|unlike))\w*(Favorite|Like)\w*Mutation$/i,
  unlike: /^(UnfavoriteTweet|DeleteLike|UnlikeTweet)$|^\w*(Unfavorite|Unlike)\w*Mutation$/i,
  retweet: /^(CreateRetweet|CreateRepost)$|^(?!.*(unretweet|unrepost))\w*(Retweet|Repost)\w*Mutation$/i,
  unretweet: /^(DeleteRetweet|DeleteRepost|UnretweetTweet)$|^\w*(Unretweet|Unrepost)\w*Mutation$/i,
  bookmark: /^(BookmarkAdd|CreateBookmark|AddBookmark)$|^(?!.*(delete|remove))\w*Bookmark\w*Mutation$/i,
  unbookmark: /^(BookmarkDelete|DeleteBookmark|RemoveBookmark)$|^\w*Bookmark(Delete|Remove)\w*Mutation$/i,
}

/** El aviso de X al confirmar (texto de un aria-live; antes era role=status) */
const TOASTS: Partial<Record<XToggle, RegExp>> = {
  retweet: /^(?!.*un)(post |tweet )?(reposted|retweeted)|^repostead|^(retwitteado|retuiteado)|^(post |tweet )?repostead/i,
  unretweet: /unreposted|unretweeted|undone|deshech|deshic|repost eliminado/i,
};

/**
 * Like / quitar like / retweet / deshacer retweet / guardar / quitar de guardados tocando los botones reales.
 * X vuelve a dibujar el artículo después de cada toque: por eso se lo busca de nuevo cada vez.
 * Web nueva: el botón está en `data-engagement-action` y su estado en `aria-pressed`; vieja: data-testid.
 * La página llega armada del servidor y un toque antes de que React la hidrate no hace nada (era el
 * "X no confirmó" de v3.20): se espera la hidratación y, si el toque no cambió nada, se reintenta.
 * Confirma el botón cambiado, la respuesta de X al pedido (MUTATIONS) o su aviso.
 */
export const toggleScript = (cmdId: string, tweetId: string, action: XToggle) =>
  wrap(
    cmdId,
    `
    var id = ${JSON.stringify(tweetId)};
    var action = ${JSON.stringify(action)};
    var kind = ${JSON.stringify(TOGGLES[action].kind)};
    var wantOn = ${JSON.stringify(TOGGLES[action].on)};
    var MUT = ${MUTATIONS[action].toString()};
    var TOAST = ${TOASTS[action] ? TOASTS[action].toString() : 'null'};
    var t0 = Date.now();
    function cur() { return focal(id); }
    function btnOf() { var m = cur(); return m && act(m, kind); }
    function isDone() { var m = cur(); return m && act(m, kind) && isOn(m, kind) === wantOn ? m : null; }
    function toast() {
      if (!TOAST) return false;
      var ts = document.querySelectorAll('[data-testid="toast"], [role="status"], [role="alert"], [aria-live]');
      for (var i = 0; i < ts.length; i++) { var tx = (ts[i].innerText || '').trim(); if (tx && TOAST.test(tx)) return true; }
      return false;
    }
    function settled() { return isDone() || answered(MUT, t0) || toast(); }
    if (!(await waitFor(cur, 15000))) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'no encontré el tweet' });
    if (!isDone()) {
      var btn = await waitFor(btnOf, 5000);
      if (!btn) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'no encontré el botón' });
      // la web nueva se hidrata unos segundos después de cargar; la vieja (o si X cambia React) sigue igual
      await waitFor(function () { return hydrated(btnOf()); }, 12000);
      await sleep(300);
      if (kind === 'retweet') {
        // el menú (abajo en la web del celu) sube con animación
        var want = wantOn ? /^(repost|repostear|retweet|retwittear|retuitear)$/i : /^(undo repost|deshacer repost|undo retweet|deshacer retweet)$/i;
        function findConfirm() {
          var c = document.querySelector(wantOn ? S.retweetConfirm : S.unretweetConfirm);
          if (c) return c;
          return Array.from(document.querySelectorAll('[role="menuitem"]')).find(function (m) { return want.test((m.innerText || '').trim()); });
        }
        // X a veces ignora el toque al botón o a "Repostear" (vuelve a dibujar el hilo, o el menú todavía está
        // subiendo): se reintenta abrir y confirmar. "Repostear" se vuelve a tocar solo si el menú sigue abierto
        // (si X lo hubiera tomado, el menú se cierra): nunca dos retweets.
        var sawMenu = false;
        for (var attempt = 0; attempt < 4 && !settled(); attempt++) {
          if (attempt) await sleep(800);
          var confirm = findConfirm();
          if (!confirm) {
            var b = btnOf();
            if (!b) continue;
            tap(b);
            confirm = await waitFor(findConfirm, 2500);
          }
          if (!confirm) continue;
          sawMenu = true;
          await sleep(400);
          // click directo: mover la página (scrollIntoView) cierra el menú de X
          confirm.click();
          if (await waitFor(settled, 4000)) break;
          var still = findConfirm();
          if (still) { tap(still, true); if (await waitFor(settled, 4000)) break; }
        }
        if (!sawMenu && !settled()) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'no apareció el menú de retweet' });
        await waitFor(settled, 6000);
      } else {
        // Se toca solo si el botón está al revés de lo pedido (leído justo antes de cada toque), así nunca
        // se deshace lo que ya quedó: antes se cortaba con el primer cambio aunque fuera al revés (break
        // temprano) y el like podía quedar dado vuelta. Si X ignoró el toque (ni el botón ni un pedido), se repite.
        for (var k = 0; k < 3 && !settled(); k++) {
          var m2 = cur(), b2 = m2 && act(m2, kind);
          if (!b2) { await sleep(800); continue; }
          if (isOn(m2, kind) === wantOn) break;
          tap(b2);
          if (await waitFor(settled, 6000)) break;
        }
      }
    }
    var ok = isDone();
    var confirmed = ok || answered(MUT, t0) || toast();
    var state = {}; state[{ like: 'liked', retweet: 'retweeted', bookmark: 'bookmarked' }[kind]] = wantOn;
    var data = ok ? parse(ok) : confirmed ? state : null;
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: !!confirmed, data: data, error: confirmed ? undefined : 'X no confirmó ' + ({ like: 'el me gusta', retweet: 'el retweet', bookmark: 'el guardado' })[kind] });
  `,
  );

/**
 * Traducciones del "Traducir post" de la web: los mismos pedidos que hace x.com,
 * con el token público de su app y la cookie ct0 de la sesión.
 * Devuelve el JSON crudo de cada tweet traducido. `dest` es el idioma de la app: X traduce al idioma del cliente.
 */
export const translateScript = (cmdId: string, ids: string[], knownBearer: string | null, dest = 'es') =>
  wrap(
    cmdId,
    `
    var ids = ${JSON.stringify(ids)};
    ${apiHeaders(cmdId, knownBearer)}
    H['x-twitter-client-language'] = ${JSON.stringify(dest)};
    var out = {};
    var failed = 0;
    await Promise.all(ids.map(async function (id) {
      try {
        var r = await fetch('https://api.x.com/1.1/strato/column/None/tweetId=' + id + ',destinationLanguage=None,translationSource=Some(Google),feature=None,timeout=None,onlyCached=None/translation/service/translateTweet', { headers: H, credentials: 'include' });
        if (r.ok) out[id] = await r.text();
        else failed++;
      } catch (e) { failed++; }
    }));
    // si fallaron todos (token vencido, límite de X) no es que no haya traducción: se reintenta otra vez
    if (failed && failed === ids.length) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'X no tradujo' });
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: true, data: { bearer: bearer, out: out } });
  `,
  );

/** El botón de publicar del editor: el viejo por data-testid, el nuevo por su texto dentro del formulario */
const SUBMIT_HELPERS = `
var POST_WORDS = /^(post|reply|postear|publicar|responder|twittear|tuitear|enviar|tweet)$/i;
function submitBtn() {
  var b = document.querySelector(S.postButton);
  if (b) return b;
  var box = document.querySelector(S.composer);
  var form = box && (box.closest('form') || box.closest('[role="dialog"]'));
  if (!form) return null;
  var bs = Array.from(form.querySelectorAll('button')).filter(function (x) { return POST_WORDS.test(btnText(x)); });
  return bs[bs.length - 1] || null;
}
function enabled(b) { return b && b.getAttribute('aria-disabled') !== 'true' && !b.disabled ? b : null; }
// después de publicar se cierra el editor (la web nueva pasa de /intent/post a /compose/post: eso no cuenta)
function composerGone() { return !document.querySelector(S.composer) || !/\\/(intent|compose)\\//.test(location.pathname); }
/** pedido con el que X publica (CreateTweet; por familia, por si cambia) */
var CREATE = /^(CreateTweet|CreateNoteTweet|CreatePost)$|^(?!.*(delete|retweet|repost|bookmark|favorite|like))\\w*Create\\w*(Tweet|Post)\\w*Mutation$/i;
function norm(x) { return String(x || '').replace(/\\s+/g, ' ').trim(); }
function valueOf(box) { return box.value !== undefined ? box.value : box.innerText; }
/**
 * El texto en el editor: x.com lo carga de ?text=, pero si no está (o quedó otro) se escribe
 * como el teclado (valor por el setter nativo + "input", para que React lo vea).
 */
function fillText(box, text) {
  if (!text || norm(valueOf(box)) === norm(text)) return true;
  box.focus();
  if (box.tagName === 'TEXTAREA' || box.tagName === 'INPUT') {
    var proto = box.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    document.execCommand('selectAll', false, null);
    document.execCommand('insertText', false, text);
  }
  return norm(valueOf(box)) === norm(text);
}
/**
 * Espera que React conecte el editor (la página llega armada del servidor y un toque antes de
 * hidratarse no hace nada: era el error de v3.20) y deja el texto.
 */
async function readyEditor(text) {
  var box = await waitFor(function () { return document.querySelector(S.composer); }, 15000);
  if (!box) return null;
  await waitFor(function () { var b = submitBtn(); return hydrated(document.querySelector(S.composer)) && (!b || hydrated(b)); }, 12000);
  await sleep(300);
  box = document.querySelector(S.composer) || box;
  fillText(box, text);
  return box;
}
/** Toca publicar y espera que X lo confirme: editor cerrado o respuesta al pedido de publicar */
async function submit(ms) {
  var t0 = Date.now();
  var post = enabled(submitBtn());
  if (!post) return 'blocked';
  tap(post);
  return (await waitFor(function () { return composerGone() || answered(CREATE, t0); }, ms)) ? 'ok' : 'unknown';
}
`;

/**
 * Publica una respuesta desde la pantalla de redactar (x.com/intent/post?in_reply_to=…; X la pasa a /compose/post).
 * Antes de publicar verifica que el editor diga "En respuesta a" / "Replying to".
 */
export const replyScript = (cmdId: string, text = '') =>
  wrap(
    cmdId,
    `
    ${SUBMIT_HELPERS}
    var box = await readyEditor(${JSON.stringify(text)});
    if (!box) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'no se abrió el editor' });
    // Si el tweet ya no existe (lo borraron), X abre el editor de un tweet nuevo, sin el tweet arriba
    // ni "Replying to": publicar ahí lo sacaría suelto. Visto en vivo (nov 2026). Se lee el diálogo
    // del editor, no el primero de la página.
    // sin el propio editor: si lo que ella escribe dice "Respondiendo a", no cuenta como contexto
    var context = await waitFor(function () {
      var dlg = box.closest('[role="dialog"]') || box.closest('form') || document.body;
      var copy = dlg.cloneNode(true);
      Array.prototype.forEach.call(copy.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]'), function (n) { n.remove(); });
      return /Replying to|Respondiendo a|En respuesta a/i.test(copy.textContent || '') ? true : null;
    }, 8000);
    if (!context) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'Ese tweet ya no está (¿lo borraron?). No respondí, para que no salga como un tweet suelto.' });
    await waitFor(function () { return enabled(submitBtn()); }, 8000);
    var r = await submit(15000);
    if (r === 'blocked') return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'X no dejó publicar la respuesta.' });
    if (r !== 'ok') return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'No sé si se publicó: fijate en x.com antes de reintentar.' });
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: true });
  `,
  );

/**
 * Tweet nuevo desde x.com/compose/post: el texto llega por la dirección (?text=; si no está, se escribe) y las fotos,
 * en base64, se cargan en el input de archivos del editor como si se hubieran elegido.
 */
export const postScript = (cmdId: string, photos: { b64: string; type: string; name: string }[], text = '') =>
  wrap(
    cmdId,
    `
    ${SUBMIT_HELPERS}
    var box = await readyEditor(${JSON.stringify(text)});
    if (!box) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'no se abrió el editor' });
    var photos = ${JSON.stringify(photos)};
    if (photos.length) {
      var input = await waitFor(function () {
        var form = box.closest('form') || box.closest('[role="dialog"]');
        return (form && form.querySelector('input[type="file"]')) || document.querySelector('input[type="file"][data-testid="fileInput"], [role="dialog"] input[type="file"], input[type="file"]');
      }, 8000);
      if (!input) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'no encontré dónde subir las fotos' });
      var dt = new DataTransfer();
      photos.forEach(function (p) {
        var bin = atob(p.b64), bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        dt.items.add(new File([bytes], p.name, { type: p.type }));
      });
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      // vista previa: la web vieja la marcaba con data-testid; la nueva muestra las fotos como blob:
      var shown = await waitFor(function () {
        var dlg = box.closest('[role="dialog"]') || box.closest('form') || document;
        var n = Math.max(document.querySelectorAll('[data-testid="attachments"] img, [data-testid="attachments"] [role="img"]').length, dlg.querySelectorAll('img[src^="blob:"]').length);
        return n >= photos.length;
      }, 25000);
      if (!shown) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'las fotos no se terminaron de subir' });
    }
    // con fotos, X deja publicar recién cuando terminan de subir
    var ready = await waitFor(function () { return enabled(submitBtn()); }, 20000);
    if (!ready) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'X no dejó publicar (¿texto muy largo?)' });
    var r = await submit(20000);
    if (r === 'blocked') return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'X no dejó publicar (¿texto muy largo?)' });
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: r === 'ok', error: r === 'ok' ? undefined : 'X no confirmó la publicación' });
  `,
  );

/** En x.com/logout toca "Cerrar sesión" sola (botón viejo por data-testid, nuevo por su texto) */
export const LOGOUT_SCRIPT = `
(function () {
  var end = Date.now() + 10000;
  function find() {
    var b = document.querySelector(${JSON.stringify(SELECTORS.logoutConfirm)});
    if (b) return b;
    return Array.from(document.querySelectorAll('[role="dialog"] button, [role="alertdialog"] button')).find(function (x) {
      return /^(log out|cerrar sesi[oó]n|salir)$/i.test((x.innerText || '').trim());
    });
  }
  (function tick() {
    var b = find();
    if (b) return b.click();
    if (Date.now() < end) setTimeout(tick, 300);
  })();
})();
true;`;

/** CSS para cuando se abre x.com a la vista: colores y fuentes de rem */
export const REM_SKIN = `
(function () {
  var css = 'html, body, main, [data-testid="primaryColumn"], div[style*="background-color: rgb(255, 255, 255)"] { background-color: #FBF7EC !important; }'
    + ' article { background: #FFFDF6 !important; border: 1px solid #E9E1CF !important; border-radius: 18px !important; margin: 8px 10px !important; }'
    + ' * { font-family: Nunito, -apple-system, sans-serif !important; }'
    + ' [data-testid="sidebarColumn"], [data-testid="BottomBar"], [aria-label="Grok"], a[href="/explore"], a[href^="/i/grok"], a[href^="/i/chat"], a[href^="/messages"] { display: none !important; }';
  var s = document.createElement('style'); s.textContent = css; document.documentElement.appendChild(s);
})();
true;`;

/**
 * Perfil (propio o ajeno): espera los datos del usuario y la primera página de tweets (de la red o del
 * HTML armado en el servidor). x.com ahora separa posts y retweets: con las mismas variables se piden
 * también los retweets (UserRepostsTimeline), para mostrarlos juntos como antes (X-11).
 */
export const profileScript = (cmdId: string, known: { bearer: string | null; repostsQid: string | null }) =>
  wrap(
    cmdId,
    `
    ${JSON_HELPERS}
    var UB = ${OPS.user.toString()}, UT = ${OPS.userTweets.toString()};
    await waitFor(function () { return captured(UB).length || ssrHas(UB); }, 15000);
    // los tweets se piden recién cuando se ve la lista: se baja un poco para que X los traiga
    // (una cuenta privada o inexistente no los pide nunca: se corta antes)
    var end = Date.now() + 12000;
    while (Date.now() < end && !captured(UT).length && !ssrHas(UT)) { window.scrollBy(0, 600); await sleep(800); }
    var ssr = ssrTexts();
    // si x.com no terminó de mandar algo (pasa en la WebView oculta), la página otra vez lo trae armado
    if ((!captured(UB).length && !ssrHas(UB)) || (!captured(UT).length && !ssrHas(UT))) { var h = await pageHtml(); if (h) ssr.push(h); }
    // la dirección del pedido de tweets: capturada, o armada con el queryId y las variables del HTML
    // (primero la del HTML: es la primera página; la de la red puede ser la segunda, con cursor)
    var base = null;
    var KEY = /key:"([\\w-]+)(\\{(?:[^"\\\\]|\\\\.)*\\})",name:"(User(?!By)\\w*(?:Tweets|Timeline)\\w*)"/;
    for (var i = 0; i < ssr.length && !base; i++) {
      var km = ssr[i].match(KEY);
      if (km) { try { base = 'https://api.x.com/graphql/' + km[1] + '/' + km[3] + '?variables=' + encodeURIComponent(JSON.parse('"' + km[2] + '"')); } catch (e) {} }
    }
    if (!base && captured(UT).length) base = noCursor(captured(UT)[0].url);
    var extra = [];
    var bearer = ${JSON.stringify(known.bearer)};
    var qid = ${JSON.stringify(known.repostsQid)};
    if (base && !/\\/UserRepostsTimeline\\?/.test(base)) {
      try {
        ${apiHeaders(cmdId, known.bearer).replace(/return send\([^;]*;/, 'throw new Error("ct0");')}
        var rurl = base.replace(/\\/graphql\\/[\\w-]+\\/\\w+\\?/, '/graphql/' + qid + '/UserRepostsTimeline?');
        var r = await fetch(rurl, { headers: H, credentials: 'include' });
        if (!r.ok) {
          // X cambió el queryId: se busca en su JS
          var found = await findQueryId('UserRepostsTimeline');
          if (found && found !== qid) {
            qid = found;
            rurl = base.replace(/\\/graphql\\/[\\w-]+\\/\\w+\\?/, '/graphql/' + qid + '/UserRepostsTimeline?');
            r = await fetch(rurl, { headers: H, credentials: 'include' });
          }
        }
        var t = r.ok ? await r.text() : '';
        if (t.indexOf('"tweet_results"') !== -1) extra.push({ op: 'UserRepostsTimeline', text: t, url: rurl });
        else qid = null;
      } catch (e) { qid = null; }
    }
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: true, data: {
      json: slim(captured(UB).concat(captured(UT).filter(function (r) { return r.op !== 'UserRepostsTimeline'; }))).concat(extra),
      ssr: fresh(ssr),
      base: base,
      bearer: bearer,
      repostsQid: qid
    } });
  `,
  );

/** Páginas siguientes de un perfil: los mismos pedidos de x.com con otro cursor (uno o varios a la vez) */
export const profileMoreScript = (cmdId: string, urls: string[], knownBearer: string | null) =>
  wrap(
    cmdId,
    `
    ${apiHeaders(cmdId, knownBearer)}
    var urls = ${JSON.stringify(urls)};
    var texts = [];
    for (var i = 0; i < urls.length; i++) {
      var r = await fetch(urls[i], { headers: H, credentials: 'include' });
      if (r.status === 401) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'login' });
      if (!r.ok) { if (i === 0) return send({ cmdId: ${JSON.stringify(cmdId)}, ok: false, error: 'X respondió ' + r.status }); texts.push(''); continue; }
      texts.push(await r.text());
    }
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: true, data: { bearer: bearer, texts: texts } });
  `,
  );

/** Guardados (x.com/i/bookmarks): espera las páginas de tweets (de la red o del HTML), bajando para traer más */
export const bookmarksScript = (cmdId: string) =>
  wrap(
    cmdId,
    `
    ${JSON_HELPERS}
    var BM = ${OPS.bookmarks.toString()};
    await waitFor(function () { return captured(BM).length || ssrHas(BM); }, 15000);
    var end = Date.now() + 6000, pages = captured(BM).length + (ssrHas(BM) ? 1 : 0);
    while (Date.now() < end && pages < 3) { window.scrollBy(0, 1200); await sleep(900); pages = captured(BM).length + (ssrHas(BM) ? 1 : 0); }
    var ssr = ssrTexts();
    if (!captured(BM).length && !ssrHas(BM)) { var h = await pageHtml(); if (h) ssr.push(h); }
    send({ cmdId: ${JSON.stringify(cmdId)}, ok: true, data: { json: slim(captured(BM)), ssr: fresh(ssr) } });
  `,
  );
