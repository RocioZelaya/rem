/**
 * @jest-environment jsdom
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  accountScript,
  bookmarksScript,
  feedScript,
  INTERCEPT,
  JSON_HELPERS,
  LOGOUT_SCRIPT,
  OPS,
  postScript,
  PRELUDE,
  profileMoreScript,
  profileScript,
  REM_SKIN,
  replyScript,
  threadScript,
  toggleScript,
  translateScript,
} from '../brainrot/x/scripts';
import {
  mergeByTime,
  parseBookmarks,
  parseThread,
  parseTimeline,
  parseUser,
  parseUserTweets,
  ssrPayloads,
  swapOp,
  withCursor,
} from '../brainrot/x/timeline';

/**
 * X-20: x.com cambió su web en nov 2026 (TanStack + Relay, sin data-testid, JSON fuera de `legacy`,
 * hilo/perfil/guardados armados en el servidor). Fixtures: respuestas reales anonimizadas.
 */
const fx = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
const home = () => JSON.parse(fx('x-home-2026-11.json'));

// jsdom no implementa innerText: alcanza con el texto plano
Object.defineProperty(HTMLElement.prototype, 'innerText', {
  get(this: HTMLElement) {
    return this.textContent;
  },
});

describe('JSON nuevo de x.com (nov 2026)', () => {
  it('inicio: data.home_timeline, content.content y campos fuera de legacy', () => {
    const tweets = parseTimeline(home());
    expect(tweets.length).toBeGreaterThanOrEqual(5);
    for (const t of tweets) {
      expect(t.id).toMatch(/^\d+$/);
      expect(t.handle).toMatch(/^usuaria\d+$/);
      expect(t.time).toMatch(/^20\d\d-/);
      expect(typeof t.likeCount).toBe('number');
      expect(t.text).not.toMatch(/^$/);
    }
    // la publicidad no entra
    const raw = JSON.stringify(home());
    const promoted = /"promoted_metadata"/.test(raw);
    if (promoted) expect(tweets.length).toBeLessThan(home().data.home_timeline.home_timeline_urt.instructions[0].entries.length - 2);
  });

  it('fotos, video mp4, cita, tweet largo y visibilidad limitada', () => {
    const tweets = parseTimeline(home());
    const photo = tweets.find((t) => t.media.length && t.videos?.every((v) => v === null));
    expect(photo?.media[0]).toMatch(/^https:\/\/pbs\.twimg\.com\/.+\?name=medium$/);
    expect(photo?.mediaRatios?.[0]).toBeGreaterThan(0);
    const video = tweets.find((t) => t.videos?.some(Boolean));
    expect(video?.videos?.find(Boolean)?.url).toMatch(/\.mp4/);
    expect(tweets.some((t) => t.quoted?.id && t.quoted.handle)).toBe(true);
    // el link t.co de la foto no queda en el texto
    expect(photo?.text).not.toMatch(/t\.co/);
  });

  it('un tweet sin `legacy` no se descarta (X-20)', () => {
    const j = home();
    const strip = (o: any): any => {
      if (Array.isArray(o)) return o.map(strip);
      if (!o || typeof o !== 'object') return o;
      const out: any = {};
      for (const [k, v] of Object.entries(o)) if (k !== 'legacy') out[k] = strip(v);
      return out;
    };
    const tweets = parseTimeline(strip(j));
    expect(tweets.length).toBe(parseTimeline(j).length);
    expect(tweets[0].time).toBeTruthy();
  });

  it('si X mueve la lista a otra clave, se busca la primera `instructions`', () => {
    const j = home();
    const moved = { data: { otra_cosa: { timeline_v3: j.data.home_timeline.home_timeline_urt } } };
    expect(parseTimeline(moved).length).toBe(parseTimeline(j).length);
  });

  it('retweets (legacy.retweeted_status_results): el original con quién lo retwitteó y el id del retweet', () => {
    const page = parseUserTweets(JSON.parse(fx('x-reposts-2026-11.json')));
    expect(page.tweets.length).toBeGreaterThan(0);
    const rt = page.tweets[0];
    expect(rt.retweetedBy).toBe('usuaria_rem');
    expect(rt.handle).not.toBe('usuaria_rem');
    expect(rt.sortId).toMatch(/^\d+$/);
    expect(rt.sortId).not.toBe(rt.id);
    expect(page.cursor).toBeTruthy();
  });
});

describe('respuestas armadas en el HTML (hilo, perfil, guardados)', () => {
  it('saca cada respuesta con su operación y la dirección para la página siguiente', () => {
    const got = ssrPayloads(fx('x-profile-2026-11.html'));
    const ops = got.map((c) => c.op);
    expect(ops).toContain('UserByScreenName');
    expect(ops).toContain('UserOriginalsTimeline');
    const tl = got.find((c) => c.op === 'UserOriginalsTimeline')!;
    expect(tl.url).toMatch(/^https:\/\/api\.x\.com\/graphql\/[\w-]+\/UserOriginalsTimeline\?variables=/);
    const vars = JSON.parse(decodeURIComponent(tl.url!.split('variables=')[1]));
    expect(vars.screenName).toBe('usuaria_rem');
    // con otro cursor y con la operación de los retweets
    const next = withCursor(tl.url!, 'CUR');
    expect(JSON.parse(decodeURIComponent(next.split('variables=')[1])).cursor).toBe('CUR');
    expect(swapOp(next, 'abc', 'UserRepostsTimeline')).toMatch(/\/graphql\/abc\/UserRepostsTimeline\?variables=/);
  });

  it('el nombre del pedido y su respuesta pueden venir en <script> distintos (se leen juntos)', () => {
    const scripts = fx('x-profile-2026-11.html').split('\n');
    expect(scripts.length).toBeGreaterThan(1);
    const alone = scripts.flatMap(ssrPayloads).filter((c) => c.op === 'UserOriginalsTimeline');
    const joined = ssrPayloads(scripts.join('\n')).filter((c) => c.op === 'UserOriginalsTimeline');
    expect(alone.length).toBe(0);
    expect(joined.length).toBe(1);
  });

  it('perfil: usuario completo (no la versión mínima), tweets y fijado primero', () => {
    const got = ssrPayloads(fx('x-profile-2026-11.html'));
    const user = got.filter((c) => OPS.user.test(c.op)).map((c) => parseUser(JSON.parse(c.text))).find(Boolean);
    expect(user?.handle).toBe('usuaria_rem');
    expect(user?.name).toBeTruthy();
    expect(user?.followers).toBeGreaterThan(0);
    const page = parseUserTweets(JSON.parse(got.find((c) => c.op === 'UserOriginalsTimeline')!.text));
    expect(page.tweets.length).toBeGreaterThan(1);
    expect(page.pinnedId).toBe(page.tweets[0].id);
    expect(page.cursor).toBeTruthy();
  });

  it('hilo: el tweet, sus respuestas con "respondiendo a" y sin los recomendados', () => {
    const html = fx('x-thread-2026-11.html');
    const got = ssrPayloads(html).filter((c) => OPS.thread.test(c.op));
    expect(got.map((c) => c.op)).toEqual(expect.arrayContaining(['TweetDetail']));
    const id = /focalTweetId\\":\\"(\d+)/.exec(html)![1];
    const parts = got.map((c) => parseThread(JSON.parse(c.text), id));
    const tweet = parts.find((p) => p.tweet)?.tweet;
    expect(tweet?.id).toBe(id);
    const replies = parts.flatMap((p) => p.replies);
    expect(replies.length).toBeGreaterThan(0);
    expect(replies.some((r) => r.inReplyToId === id && r.inReplyToHandle)).toBe(true);
  });

  it('guardados: BookmarkTimeline', () => {
    const got = ssrPayloads(fx('x-bookmarks-2026-11.html')).filter((c) => OPS.bookmarks.test(c.op));
    expect(got.length).toBe(1);
    expect(parseBookmarks(JSON.parse(got[0].text)).length).toBeGreaterThan(1);
  });

  it('perfil: posts y retweets juntos, del más nuevo al más viejo', () => {
    const got = ssrPayloads(fx('x-profile-2026-11.html'));
    const posts = parseUserTweets(JSON.parse(got.find((c) => c.op === 'UserOriginalsTimeline')!.text)).tweets.slice(1);
    const rts = parseUserTweets(JSON.parse(fx('x-reposts-2026-11.json'))).tweets;
    const all = mergeByTime(posts, rts);
    expect(all.length).toBe(posts.length + rts.length);
    const keys = all.map((t) => BigInt(t.sortId ?? t.id));
    for (let i = 1; i < keys.length; i++) expect(keys[i - 1] >= keys[i]).toBe(true);
  });
});

type Api = {
  parse: (a: Element) => Record<string, any> | null;
  needsLogin: () => boolean;
  whoAmI: () => Record<string, any> | null;
  act: (a: Element, kind: string) => Element | null;
  isOn: (a: Element, kind: string) => boolean;
};
const load = () =>
  new Function(`${PRELUDE}; return { parse: parse, needsLogin: needsLogin, whoAmI: whoAmI, act: act, isOn: isOn };`)() as Api;

describe('HTML de la web nueva (sin data-testid)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    delete (window as any).__INITIAL_DATA__;
    delete (window as any).__remJson;
    document.cookie = 'twid=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });

  it('lee un artículo: autor, texto, fecha por el id, foto y contadores', () => {
    document.body.innerHTML = fx('x-article-2026-11.html');
    const t = load().parse(document.querySelector('article')!)!;
    expect(t.handle).toBe('usuaria9');
    expect(t.name).toBe('Persona 9');
    expect(t.text).toBe('texto del artículo');
    expect(t.id).toMatch(/^\d+$/);
    expect(t.time).toMatch(/^2026-11-/);
    expect(t.media[0]).toMatch(/pbs\.twimg\.com\/media\/.+name=medium/);
    expect(t.likeCount).toBeGreaterThan(1000);
    expect(t.replyCount).toBeGreaterThan(0);
    expect(t.liked).toBe(false);
    expect(t.bookmarked).toBe(false);
  });

  it('like/retweet/guardado: botón por data-engagement-action y estado por aria-pressed', () => {
    document.body.innerHTML = fx('x-article-2026-11.html');
    const api = load();
    const a = document.querySelector('article')!;
    expect(api.act(a, 'like')?.tagName).toBe('BUTTON');
    expect(api.act(a, 'bookmark')?.getAttribute('aria-label')).toBe('Bookmark');
    expect(api.isOn(a, 'like')).toBe(false);
    api.act(a, 'like')!.setAttribute('aria-pressed', 'true');
    expect(api.isOn(a, 'like')).toBe(true);
    expect(api.parse(a)!.liked).toBe(true);
  });

  it('sesión: no da falso "iniciá sesión" si faltan los testids viejos (X-20)', () => {
    const api = load();
    // web nueva con sesión: viewerId en la página, sin ningún data-testid
    (window as any).__INITIAL_DATA__ = { viewerId: '1', viewerScreenName: 'usuaria_rem' };
    document.body.innerHTML = '<a href="/login">algo</a><article></article>';
    expect(api.needsLogin()).toBe(false);
    // web nueva sin sesión
    (window as any).__INITIAL_DATA__ = { viewerId: null };
    expect(api.needsLogin()).toBe(true);
    // web vieja/desconocida: la cookie twid alcanza
    delete (window as any).__INITIAL_DATA__;
    document.cookie = 'twid=u%3D1';
    expect(api.needsLogin()).toBe(false);
    document.cookie = 'twid=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    expect(api.needsLogin()).toBe(true);
  });

  it('quién sos: de __INITIAL_DATA__ y la foto de viewerQuery', () => {
    (window as any).__INITIAL_DATA__ = { viewerId: '1000000001', viewerScreenName: 'usuaria_rem' };
    (window as any).__remJson = [
      { op: 'viewerQuery', text: JSON.stringify({ data: { viewer: { user_results: { result: { core: { name: 'Rem' }, avatar: { image_url: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' } } } } } }) },
    ];
    expect(load().whoAmI()).toEqual({ handle: 'usuaria_rem', name: 'Rem', avatar: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg', uid: '1000000001' });
  });
});

describe('scripts de la página', () => {
  it('son JS válido (un error de escape rompería todo en silencio)', () => {
    const all = [
      INTERCEPT,
      LOGOUT_SCRIPT,
      REM_SKIN,
      feedScript('a', 5),
      accountScript('a'),
      threadScript('a', '1'),
      profileScript('a', { bearer: null, repostsQid: 'q' }),
      profileMoreScript('a', ['https://api.x.com/graphql/q/UserTweets?variables=%7B%7D'], null),
      bookmarksScript('a'),
      toggleScript('a', '1', 'retweet'),
      translateScript('a', ['1'], null),
      replyScript('a'),
      postScript('a', []),
    ];
    for (const s of all) expect(() => new Function(s)).not.toThrow();
  });

  it('espera la respuesta armada en el servidor, no solo su nombre (llegan en <script> distintos)', () => {
    const scripts = fx('x-profile-2026-11.html').split('\n');
    const withName = scripts.findIndex((s) => /name:"UserOriginalsTimeline"/.test(s));
    const withResult = scripts.findIndex((s, i) => i > withName && /result:/.test(s) && s.includes('requestId:3'));
    const has = (list: string[]) => {
      (window as any).__remSsr = list;
      return new Function(`${PRELUDE}; ${JSON_HELPERS}; return ssrHas(/^UserOriginalsTimeline/);`)() as boolean;
    };
    expect(has(scripts.slice(0, withName + 1))).toBe(false);
    expect(has(scripts.slice(0, Math.max(withResult, withName) + 1))).toBe(true);
    delete (window as any).__remSsr;
  });

  it('el perfil arma la dirección de los tweets desde el HTML (queryId y variables)', () => {
    const src = profileScript('a', { bearer: null, repostsQid: 'q' });
    const KEY = eval(/var KEY = (\/.*\/);/.exec(src)![1]) as RegExp;
    const m = fx('x-profile-2026-11.html').match(KEY)!;
    expect(m[3]).toBe('UserOriginalsTimeline');
    expect(JSON.parse(JSON.parse(`"${m[2]}"`)).screenName).toBe('usuaria_rem');
  });
});

describe('INTERCEPT: captura lo que pide x.com', () => {
  const body = JSON.stringify({ data: { home_timeline: {} } });
  // como en la página: se instala una sola vez, antes de que cargue x.com
  beforeAll(() => {
    delete (window as any).__remJson;
    (window as any).fetch = jest.fn(async () => ({ clone: () => ({ text: async () => body }) }));
    new Function(INTERCEPT)();
  });
  beforeEach(() => {
    (window as any).__remJson = [];
  });

  it('fetch con string, URL o Request', async () => {
    await window.fetch('https://api.x.com/graphql/abc/HomeTimeline');
    await window.fetch(new URL('https://api.x.com/graphql/abc/HomeLatestTimelineQuery?variables=%7B%7D'));
    await window.fetch({ url: 'https://api.x.com/graphql/abc/TweetDetail?x=1' } as unknown as Request);
    await window.fetch('https://api.x.com/1.1/hashflags.json');
    await new Promise((r) => setTimeout(r, 0));
    expect((window as any).__remJson.map((r: any) => r.op)).toEqual(['HomeTimeline', 'HomeLatestTimelineQuery', 'TweetDetail']);
  });

  it('respuestas armadas en el servidor: el <script> se lee entero aunque haya aparecido a medias (v3.23)', async () => {
    // x.com transmite la página: el nodo aparece con parte del texto y el resto llega después
    const s = document.createElement('script');
    s.type = 'text/x-rem-test'; // que jsdom no lo ejecute
    s.textContent = '{requestId:3,key:"q{}",result:{kind:"Result.Ok",value:"{\\"da';
    document.body.appendChild(s);
    await new Promise((r) => setTimeout(r, 0));
    s.appendChild(document.createTextNode('ta\\":1}"}}'));
    s.remove();
    const texts = new Function(`${PRELUDE}; ${JSON_HELPERS}; return ssrTexts();`)() as string[];
    expect(texts).toContain('{requestId:3,key:"q{}",result:{kind:"Result.Ok",value:"{\\"data\\":1}"}}');
  });

  it('XHR con responseType json', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', 'https://api.x.com/graphql/abc/BookmarkTimeline');
    Object.defineProperty(xhr, 'responseType', { value: 'json' });
    Object.defineProperty(xhr, 'response', { value: { data: { ok: 1 } } });
    xhr.dispatchEvent(new Event('load'));
    // `at`: cuándo llegó (con eso se confirma un like/retweet por la respuesta de X, X-06)
    expect((window as any).__remJson).toEqual([{ op: 'BookmarkTimeline', text: '{"data":{"ok":1}}', url: 'https://api.x.com/graphql/abc/BookmarkTimeline', at: expect.any(Number) }]);
  });
});

describe('último error de X (x_last_error)', () => {
  it('motivo según lo que manda la página y se guarda con lo que vio', () => {
    jest.isolateModules(() => {
      const saved: Record<string, string> = {};
      jest.doMock('@/db', () => ({ setKv: (k: string, v: string) => (saved[k] = v), getKvJson: (k: string, f: unknown) => (saved[k] ? JSON.parse(saved[k]) : f) }));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- con el mock de @/db de este test
      const { reasonOf, saveXError, getXLastError, X_LAST_ERROR } = require('../brainrot/x/errors');
      expect(reasonOf('login')).toBe('login');
      expect(reasonOf('timeout')).toBe('timeout');
      expect(reasonOf('sin conexión')).toBe('offline');
      expect(reasonOf('X respondió 404')).toBe('http');
      expect(reasonOf('no encontré el botón')).toBe('script');
      saveXError('feed', 'unreadable', { ops: ['HomeTimeline'], url: 'https://x.com/home' });
      expect(X_LAST_ERROR).toBe('x_last_error');
      const e = getXLastError();
      expect(e).toMatchObject({ step: 'feed', reason: 'unreadable', ops: ['HomeTimeline'], url: 'https://x.com/home' });
      expect(new Date(e.at).getTime()).toBeGreaterThan(0);
      warn.mockRestore();
    });
  });
});
