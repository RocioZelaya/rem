/**
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://x.com/Moli_Malone/status/1738606956422594579"}
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { JSON_HELPERS, PRELUDE, threadMoreScript, toggleScript } from '../brainrot/x/scripts';
import { fallbackDetailUrl, readDetailPages, readThread } from '../brainrot/x/thread';
import { enrich, type SyndTweet } from '../brainrot/x/syndication';
import { parseThread, ssrPayloads, threadCursor } from '../brainrot/x/timeline';
import type { Tweet } from '../brainrot/x/types';

/**
 * v3.22 (X-05/06/08), con lo visto en vivo en x.com (nov 2026):
 * - el TweetDetail que viene armado en el HTML puede traer solo el tweet y un cursor: las respuestas
 *   llegan en la página siguiente (x.com la pide al bajar), a veces después de páginas vacías;
 * - en la web nueva la cita es un <article> adentro del artículo y su tarjeta tiene un link propio afuera:
 *   el like de un tweet con cita fallaba con "no encontré el tweet";
 * - la WebView arranca en about:blank y el script corría ahí (document.cookie tiraba error).
 */
const fx = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
const FOCAL = '1738606956422594579';
const QUOTED = '1344742793357512704';

Object.defineProperty(HTMLElement.prototype, 'innerText', {
  get(this: HTMLElement) {
    return this.textContent;
  },
});
Element.prototype.scrollIntoView = function () {};

describe('hilo: respuestas en la página siguiente (X-08)', () => {
  it('el HTML trae solo el tweet y el cursor de abajo', () => {
    const p = parseThread(JSON.parse(fx('x-thread-cursoronly-2026-11.json')), FOCAL);
    expect(p.tweet?.id).toBe(FOCAL);
    expect(p.tweet?.replyCount).toBe(1);
    expect(p.replies).toEqual([]);
    expect(p.cursor).toMatch(/^DAAK/);
  });

  it('una página vacía sigue con otro cursor (x.com sigue cargando)', () => {
    const first = parseThread(JSON.parse(fx('x-thread-cursoronly-2026-11.json')), FOCAL);
    const next = parseThread(JSON.parse(fx('x-thread-emptypage-2026-11.json')), FOCAL);
    expect(next.replies).toEqual([]);
    expect(next.cursor).toBeTruthy();
    expect(next.cursor).not.toBe(first.cursor);
  });

  it('el hilo con respuestas también trae su cursor para "ver más respuestas"', () => {
    const html = fx('x-thread-2026-11.html');
    const id = /focalTweetId\\":\\"(\d+)/.exec(html)![1];
    const td = ssrPayloads(html).find((c) => c.op === 'TweetDetail')!;
    const p = parseThread(JSON.parse(td.text), id);
    expect(p.replies.length).toBeGreaterThan(0);
    expect(p.cursor).toBeTruthy();
    // la dirección del pedido sale del HTML (queryId + variables): con ella se pide la página siguiente
    expect(td.url).toMatch(/\/graphql\/[\w-]+\/TweetDetail\?variables=/);
  });

  it('respuestas que se suman a una conversación (TimelineAddToModule / moduleItems)', () => {
    const html = fx('x-thread-2026-11.html');
    const id = /focalTweetId\\":\\"(\d+)/.exec(html)![1];
    const json = JSON.parse(ssrPayloads(html).find((c) => c.op === 'TweetDetail')!.text);
    const ins = json.data.threaded_conversation_with_injections_v2.instructions as any[];
    const entries = ins.flatMap((i) => i.entries ?? []);
    const module = entries.find((e) => String(e.entry_id ?? e.entryId).startsWith('conversationthread-') && e.content?.items);
    const items = module.content.items;
    const page = { data: { threaded_conversation_with_injections_v2: { instructions: [{ type: 'TimelineAddToModule', moduleItems: items }] } } };
    const p = parseThread(page, id);
    expect(p.replies.length).toBe(items.length);
  });

  it('cursor: el de abajo primero; si no hay, "mostrar más" del final; nunca los de adentro de una conversación', () => {
    const cur = (type: string, value: string) => ({ content: { __typename: 'TimelineTimelineCursor', cursor_type: type, value } });
    expect(threadCursor([{ entries: [cur('Top', 't'), cur('ShowMoreThreads', 's'), cur('Bottom', 'b')] }])).toBe('b');
    expect(threadCursor([{ entries: [cur('Top', 't'), cur('ShowMoreThreadsPrompt', 's')] }])).toBe('s');
    // viejo formato (cursorType adentro de itemContent)
    expect(threadCursor([{ entries: [{ content: { itemContent: { cursorType: 'Bottom', value: 'v' } } }] }])).toBe('v');
    const inModule = { content: { items: [{ item: { itemContent: { cursorType: 'ShowMore', value: 'm' } } }] } };
    expect(threadCursor([{ entries: [inModule] }])).toBeNull();
  });
});

type Reply = { ok: boolean; data?: any; error?: string };
function run(script: string): Promise<Reply> {
  return new Promise((resolve) => {
    (window as any).ReactNativeWebView = { postMessage: (m: string) => resolve(JSON.parse(m)) };
    new Function(script)();
  });
}

describe('tweet con cita en la web nueva (X-06)', () => {
  beforeEach(() => {
    document.body.innerHTML = fx('x-quotetweet-2026-11.html');
    (window as any).__INITIAL_DATA__ = { viewerId: '1', viewerScreenName: 'usuaria_rem' };
    (window as any).__remJson = [];
  });

  const api = () =>
    new Function(`${PRELUDE}; return { focal: focal, parse: parse };`)() as { focal: (id: string) => Element | null; parse: (a: Element) => any };

  it('encuentra el tweet (no el citado) y separa la cita', () => {
    const outer = document.querySelector('article')!;
    const f = api().focal(FOCAL);
    expect(f).toBe(outer);
    const t = api().parse(f!);
    expect(t.id).toBe(FOCAL);
    expect(t.handle).toBe('Moli_Malone');
    expect(t.quoted?.id).toBe(QUOTED);
    // la foto de la cita no se mezcla con la del tweet
    expect(t.media.length).toBe(1);
    expect(t.quoted.media.length).toBe(1);
    expect(t.media[0]).not.toBe(t.quoted.media[0]);
    // el citado no es este artículo
    expect(api().focal(QUOTED)).toBeNull();
  });

  it('el like se toca una vez y se confirma por el botón', async () => {
    const button = document.querySelector('article [data-engagement-action="like"] button') as HTMLButtonElement;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    (button as any).__reactProps$test = {};
    let taps = 0;
    button.addEventListener('click', () => {
      taps++;
      setTimeout(() => button.setAttribute('aria-pressed', 'true'), 200);
    });
    const r = await run(toggleScript('c', FOCAL, 'like'));
    expect(r.ok).toBe(true);
    expect(r.data.liked).toBe(true);
    expect(taps).toBe(1);
  }, 20000);

  it('si ya estaba como se pidió, no lo toca (nunca lo deja al revés)', async () => {
    const button = document.querySelector('article [data-engagement-action="like"] button') as HTMLButtonElement;
    button.setAttribute('aria-pressed', 'true');
    (button as any).__reactProps$test = {};
    let taps = 0;
    button.addEventListener('click', () => taps++);
    const r = await run(toggleScript('c', FOCAL, 'like'));
    expect(r.ok).toBe(true);
    expect(taps).toBe(0);
  }, 20000);
});

describe('about:blank', () => {
  it('los scripts no corren fuera de x.com (la WebView arranca en about:blank)', () => {
    const post = jest.fn();
    (window as any).ReactNativeWebView = { postMessage: post };
    const src = toggleScript('c', FOCAL, 'like');
    // misma página, otra dirección: se evalúa el script con un location falso
    // la misma página con otra dirección: \`location\` se reemplaza por una de about:blank
    new Function('location', src)({
      protocol: 'about:',
      hostname: '',
      href: 'about:blank',
      pathname: 'blank',
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('"ver más respuestas" es JS válido y pide con el cursor', () => {
    const s = threadMoreScript('c', 'https://api.x.com/graphql/q/TweetDetail?variables=%7B%22cursor%22%3Anull%7D', 'CUR', 'tok');
    expect(() => new Function(s)).not.toThrow();
    expect(s).toContain('"CUR"');
  });
});

describe('hasta 20 fotos por post (X-05)', () => {
  const photo = (i: number) => ({ media_url_https: `https://pbs.twimg.com/media/F${i}.jpg`, type: 'photo', original_info: { width: 800, height: 600 } });

  it('del JSON de x.com se leen todas (antes, 4)', () => {
    const json = JSON.parse(fx('x-thread-cursoronly-2026-11.json'));
    // las 20 fotos en el tweet, en todos los lugares donde viene (entrada del hilo y TweetResultByRestId)
    const put = (o: any): void => {
      if (!o || typeof o !== 'object') return;
      if (o.rest_id === FOCAL && o.media_entities2) o.media_entities2 = Array.from({ length: 20 }, (_, i) => photo(i));
      Object.values(o).forEach(put);
    };
    put(json);
    const t = parseThread(json, FOCAL).tweet!;
    expect(t.media).toHaveLength(20);
    expect(t.mediaRatios).toHaveLength(20);
    expect(t.media[19]).toBe('https://pbs.twimg.com/media/F19.jpg?name=medium');
  });

  it('de los datos públicos (syndication) también', () => {
    const base = parseThread(JSON.parse(fx('x-thread-cursoronly-2026-11.json')), FOCAL).tweet as Tweet;
    const synd = { id_str: FOCAL, text: 'x', mediaDetails: Array.from({ length: 7 }, (_, i) => photo(i)) } as unknown as SyndTweet;
    const t = enrich({ ...base, media: [], mediaRatios: [] }, synd);
    expect(t.media).toHaveLength(7);
    expect(t.mediaRatios).toHaveLength(7);
  });

  it('del HTML de la página también', () => {
    const imgs = Array.from({ length: 6 }, (_, i) => `<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/H${i}.jpg?name=small"></div>`).join('');
    document.body.innerHTML = `<article><a href="/a/status/1">1h</a>${imgs}</article>`;
    const parse = new Function(`${PRELUDE}; return parse;`)() as (a: Element) => any;
    expect(parse(document.querySelector('article')!).media).toHaveLength(6);
  });
});

/**
 * v3.23 (X-08), probado en vivo con los 28 tweets del inicio: 15 abrían sin respuestas ("X dice N
 * respuestas…") o con "X mandó una página que no entiendo". x.com transmite el HTML del tweet de a
 * pedazos y el <script> del TweetDetail se guardaba a medias: el nombre y el comienzo de "Result.Ok"
 * ya estaban (rem lo daba por llegado) pero el valor venía cortado y no se podía leer.
 */
describe('hilo con el TweetDetail cortado (X-08, v3.23)', () => {
  const page = JSON.parse(fx('x-thread-truncated-2026-11.json')) as { tweetId: string; ssr: string[] };
  const names = (texts: string[]) => new Function('texts', `${PRELUDE}; ${JSON_HELPERS}; return ssrNames(texts);`)(texts) as string[];

  it('un resultado cortado no cuenta como llegado (se sigue esperando)', () => {
    const n = names(page.ssr);
    expect(n).toContain('TweetResultByRestId');
    expect(n).not.toContain('TweetDetail');
  });

  it('se lee el tweet y la dirección del TweetDetail para pedirlo por la API', () => {
    const th = readThread({ ssr: page.ssr, tweet: null }, page.tweetId);
    expect(th.tweet?.id).toBe(page.tweetId);
    expect(th.tweet?.replyCount).toBeGreaterThan(200);
    expect(th.detail).toBe(false);
    expect(th.replies).toEqual([]);
    expect(th.gone).toBe(false);
    // la misma que armó la página (queryId y variables), aunque su respuesta no haya llegado
    expect(th.detailUrl).toMatch(/\/graphql\/[\w-]+\/TweetDetail\?variables=/);
    expect(JSON.parse(decodeURIComponent(th.detailUrl.split('variables=')[1])).focalTweetId).toBe(page.tweetId);
  });

  it('sin pedido en la página, el TweetDetail conocido con el id', () => {
    const u = fallbackDetailUrl('42');
    const v = JSON.parse(decodeURIComponent(u.split('variables=')[1]));
    expect(u).toMatch(/\/TweetDetail\?/);
    expect(v.focalTweetId).toBe('42');
    expect(v.cursor).toBeUndefined();
  });

  it('la primera página por la API trae el tweet, las respuestas y el cursor', () => {
    const html = fx('x-thread-2026-11.html');
    const id = /focalTweetId\\":\\"(\d+)/.exec(html)![1];
    const td = ssrPayloads(html).find((c) => c.op === 'TweetDetail')!;
    const p = readDetailPages([td.text], id, td.url!, null)!;
    expect(p.tweet?.id).toBe(id);
    expect(p.replies.length).toBeGreaterThan(0);
    expect(p.more?.cursor).toBeTruthy();
    expect(p.gone).toBe(false);
    expect(readDetailPages(['<html>'], id, td.url!, null)).toBeNull();
  });

  it('"primera página" es JS válido y pide sin cursor', () => {
    const s = threadMoreScript('c', fallbackDetailUrl('42'), null, 'tok');
    expect(() => new Function(s)).not.toThrow();
    expect(s).toContain('else delete v.cursor');
  });
});

describe('hilo abierto por el id de un retweet (X-08, v3.23)', () => {
  it('se reconoce el original (las respuestas cuelgan de él)', () => {
    const page = JSON.parse(fx('x-thread-retweet-2026-11.json')) as { tweetId: string; originalId: string; ssr: string[] };
    const th = readThread({ ssr: page.ssr, tweet: null }, page.tweetId);
    expect(th.tweet?.id).toBe(page.originalId);
    expect(th.replies).toEqual([]);
  });
});

describe('tweet que no existe (X-08, v3.23)', () => {
  it('X manda solo el id: "ya no está", no "una página que no entiendo"', () => {
    const page = JSON.parse(fx('x-thread-gone-2026-11.json')) as { tweetId: string; ssr: string[] };
    const th = readThread({ ssr: page.ssr, tweet: null }, page.tweetId);
    expect(th.tweet).toBeNull();
    expect(th.gone).toBe(true);
  });
});
