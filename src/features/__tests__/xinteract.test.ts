/**
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://x.com/usuaria2/status/2121755474919858271"}
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { MUTATIONS, postScript, PRELUDE, replyScript, toggleScript } from '../brainrot/x/scripts';

/**
 * X-06/08/10/14/20 (v3.21): los scripts reales de like, retweet, guardar, responder y twittear corren contra
 * el HTML que trae x.com desde nov 2026 (capturado en vivo y anonimizado). La página llega armada del servidor
 * y React la "hidrata" después: un toque antes no hace nada. Acá React se simula: el botón recién responde
 * cuando tiene su `__reactProps$…` (como en la página de verdad).
 */
const fx = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
const ID = '2121755474919858271';

// jsdom no implementa innerText ni scrollIntoView
Object.defineProperty(HTMLElement.prototype, 'innerText', {
  get(this: HTMLElement) {
    return this.textContent;
  },
});
Element.prototype.scrollIntoView = function () {};

type Reply = { ok: boolean; data?: any; error?: string };

/** Corre un script de la página y espera lo que le manda a la app */
function run(script: string): Promise<Reply> {
  return new Promise((resolve) => {
    (window as any).ReactNativeWebView = { postMessage: (m: string) => resolve(JSON.parse(m)) };
    new Function(script)();
  });
}

/** "Hidrata" un elemento: React le pone sus props y recién ahí responde a los toques */
function hydrate(el: Element, onClick?: (e: Event) => void) {
  (el as any).__reactProps$test = {};
  if (onClick) el.addEventListener('click', onClick);
}

const article = () => document.querySelector('article')!;
const btn = (kind: string) => article().querySelector(`[data-engagement-action="${kind}"] button`) as HTMLButtonElement;
const later = (ms: number, fn: () => void) => setTimeout(fn, ms);

beforeEach(() => {
  document.body.innerHTML = '';
  (window as any).__INITIAL_DATA__ = { viewerId: '1', viewerScreenName: 'usuaria_rem' };
  (window as any).__remJson = [];
  history.replaceState(null, '', `/usuaria2/status/${ID}`);
});

describe('página de un tweet (web nueva)', () => {
  it('encuentra el tweet principal aunque no tenga <time> y lee su estado', () => {
    document.body.innerHTML = fx('x-tweetpage-2026-11.html');
    const api = new Function(`${PRELUDE}; return { focal: focal, parse: parse };`)() as {
      focal: (id: string) => Element | null;
      parse: (a: Element) => any;
    };
    const f = api.focal(ID);
    expect(f).toBe(article());
    const t = api.parse(f!);
    expect(t.id).toBe(ID);
    expect(t.handle).toBe('usuaria2');
    expect(t.text).toBe('texto del tweet principal');
    expect(t.likeCount).toBe(26108);
    expect(t.liked).toBe(false);
  });

  it('las operaciones de X que confirman cada acción (vistas en vivo)', () => {
    expect(MUTATIONS.like.test('FavoriteTweet')).toBe(true);
    expect(MUTATIONS.like.test('likeButtonControlUnfavoriteMutation')).toBe(false);
    expect(MUTATIONS.like.test('UserLikes')).toBe(false);
    expect(MUTATIONS.unlike.test('likeButtonControlUnfavoriteMutation')).toBe(true);
    expect(MUTATIONS.retweet.test('CreateRetweet')).toBe(true);
    expect(MUTATIONS.retweet.test('UserRepostsTimeline')).toBe(false);
    expect(MUTATIONS.unretweet.test('retweetButtonUnretweetMutation')).toBe(true);
    expect(MUTATIONS.bookmark.test('BookmarkAdd')).toBe(true);
    expect(MUTATIONS.bookmark.test('BookmarkTimeline')).toBe(false);
    expect(MUTATIONS.unbookmark.test('BookmarkDelete')).toBe(true);
  });
});

describe('toggleScript: like / guardar', () => {
  it('espera que React hidrate el botón antes de tocar (era el "X no confirmó el me gusta")', async () => {
    document.body.innerHTML = fx('x-tweetpage-2026-11.html') + '<div aria-live="polite"></div>';
    let clicks = 0;
    // hasta hidratarse, el toque no hace nada (no hay handler)
    later(900, () =>
      hydrate(btn('like'), () => {
        clicks++;
        later(150, () => btn('like').setAttribute('aria-pressed', 'true'));
      }),
    );
    const r = await run(toggleScript('c', ID, 'like'));
    expect(r.ok).toBe(true);
    expect(r.data.liked).toBe(true);
    expect(clicks).toBe(1);
  });

  it('si X ignora el toque, lo vuelve a tocar una sola vez de más', async () => {
    document.body.innerHTML = fx('x-tweetpage-2026-11.html');
    let clicks = 0;
    hydrate(btn('bookmark'), () => {
      clicks++;
      if (clicks === 2) btn('bookmark').setAttribute('aria-pressed', 'true');
    });
    const r = await run(toggleScript('c', ID, 'bookmark'));
    expect(r.ok).toBe(true);
    expect(r.data.bookmarked).toBe(true);
    expect(clicks).toBe(2);
  }, 20000);

  it('ya hecho: no toca nada', async () => {
    document.body.innerHTML = fx('x-tweetpage-2026-11.html');
    btn('like').setAttribute('aria-pressed', 'true');
    let clicks = 0;
    hydrate(btn('like'), () => clicks++);
    const r = await run(toggleScript('c', ID, 'like'));
    expect(r.ok).toBe(true);
    expect(clicks).toBe(0);
  });

  it('confirma por la respuesta de X al pedido aunque el botón tarde en cambiar', async () => {
    document.body.innerHTML = fx('x-tweetpage-2026-11.html');
    hydrate(btn('like'), () => {
      later(100, () => (window as any).__remJson.push({ op: 'FavoriteTweet', text: '{"data":{"favorite_tweet":"Done"}}', url: '', at: Date.now() }));
    });
    const r = await run(toggleScript('c', ID, 'like'));
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({ liked: true });
  });

  it('sin cambio ni respuesta: avisa que X no confirmó (un aviso vacío no cuenta)', async () => {
    document.body.innerHTML = fx('x-tweetpage-2026-11.html') + '<div aria-live="polite"></div><div role="status"></div>';
    hydrate(btn('like'), () => {});
    const r = await run(toggleScript('c', ID, 'like'));
    expect(r.ok).toBe(false);
    expect(r.error).toBe('X no confirmó el me gusta');
  }, 30000);
});

describe('toggleScript: retweet (menú de base-ui)', () => {
  /** el menú de la web nueva: role=menu con role=menuitem "Repostear"/"Cita" (o "Deshacer repost") */
  function openMenu(first: string, onPick: () => void) {
    const holder = document.createElement('div');
    holder.innerHTML = fx('x-rtmenu-2026-11.html').replace('Repostear', first);
    document.body.appendChild(holder);
    const item = Array.from(holder.querySelectorAll('[role="menuitem"]')).find((m) => m.textContent === first)!;
    item.addEventListener('click', () => {
      holder.remove();
      onPick();
    });
  }

  it('abre el menú y toca "Repostear"', async () => {
    document.body.innerHTML = fx('x-tweetpage-2026-11.html');
    let picks = 0;
    hydrate(btn('retweet'), () => openMenu('Repostear', () => (picks++, btn('retweet').setAttribute('aria-pressed', 'true'))));
    const r = await run(toggleScript('c', ID, 'retweet'));
    expect(r.ok).toBe(true);
    expect(r.data.retweeted).toBe(true);
    expect(picks).toBe(1);
  });

  it('el primer toque no abre el menú: reintenta', async () => {
    document.body.innerHTML = fx('x-tweetpage-2026-11.html');
    let taps = 0;
    hydrate(btn('retweet'), () => {
      if (++taps === 1) return;
      openMenu('Repostear', () => btn('retweet').setAttribute('aria-pressed', 'true'));
    });
    const r = await run(toggleScript('c', ID, 'retweet'));
    expect(r.ok).toBe(true);
    expect(taps).toBe(2);
  }, 20000);

  it('deshacer: confirma por el aviso de X ("Post unreposted")', async () => {
    document.body.innerHTML = fx('x-tweetpage-2026-11.html') + '<div aria-live="polite"></div>';
    btn('retweet').setAttribute('aria-pressed', 'true');
    hydrate(btn('retweet'), () =>
      openMenu('Deshacer repost', () => (document.querySelector('[aria-live]')!.textContent = 'Post unreposted')),
    );
    const r = await run(toggleScript('c', ID, 'unretweet'));
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({ retweeted: false });
  });
});

describe('replyScript', () => {
  /** el editor de respuesta: textarea + "Responder"; al publicar X cierra el diálogo y vuelve al inicio */
  function setup(opts: { context?: boolean; hydrateAfter?: number } = {}) {
    let html = fx('x-reply-2026-11.html');
    if (opts.context === false) html = html.replace(/<div>En respuesta a <span>@usuaria2<\/span><\/div>/, '');
    document.body.innerHTML = html;
    history.replaceState(null, '', `/compose/post?in_reply_to=${ID}&text=hola`);
    const posted: string[] = [];
    const go = () => {
      const box = document.querySelector('[role="dialog"] textarea') as HTMLTextAreaElement;
      const send = Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) => b.textContent === 'Responder')!;
      hydrate(box);
      hydrate(send, () => {
        posted.push(box.value);
        later(100, () => {
          document.querySelector('[role="dialog"]')!.remove();
          history.replaceState(null, '', '/home');
        });
      });
    };
    if (opts.hydrateAfter) later(opts.hydrateAfter, go);
    else go();
    return posted;
  }

  it('publica después de la hidratación y con el texto que le pasa rem', async () => {
    const posted = setup({ hydrateAfter: 700 });
    // X no cargó ?text=: lo escribe el script
    (document.querySelector('[role="dialog"] textarea') as HTMLTextAreaElement).value = '';
    const r = await run(replyScript('c', 'respuesta desde rem'));
    expect(r).toMatchObject({ ok: true });
    expect(posted).toEqual(['respuesta desde rem']);
  });

  it('sin "En respuesta a" no publica (saldría como tweet suelto)', async () => {
    const posted = setup({ context: false });
    const r = await run(replyScript('c', 'hola'));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/ya no está/);
    expect(posted).toEqual([]);
  }, 20000);
});

describe('postScript', () => {
  it('sube la foto al input del editor, espera la vista previa y publica', async () => {
    // el editor recién abierto, sin la vista previa de la captura
    document.body.innerHTML = fx('x-compose-2026-11.html').replace(/<img alt="Vista previa[^>]*>/, '');
    history.replaceState(null, '', '/compose/post?text=hola');
    const dlg = document.querySelector('[role="dialog"]')!;
    const box = dlg.querySelector('textarea') as HTMLTextAreaElement;
    const input = dlg.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    // jsdom no tiene DataTransfer ni deja asignar files
    let files: File[] = [];
    Object.defineProperty(input, 'files', { configurable: true, get: () => files, set: (v) => (files = v) });
    (globalThis as any).DataTransfer = class {
      list: File[] = [];
      items = { add: (f: File) => this.list.push(f) };
      get files() {
        return this.list;
      }
    };
    input.addEventListener('change', () => {
      const img = document.createElement('img');
      img.setAttribute('src', 'blob:https://x.com/1');
      later(200, () => dlg.appendChild(img));
    });
    const send = Array.from(dlg.querySelectorAll('button')).find((b) => b.textContent === 'Post')!;
    const posted: { text: string; files: number }[] = [];
    hydrate(box);
    hydrate(send, () => {
      // x.com deja un espacio al final del texto de ?text=: no se reescribe por eso
      posted.push({ text: box.value.trim(), files: files.length });
      later(100, () => {
        dlg.remove();
        history.replaceState(null, '', '/home');
      });
    });
    const png = Buffer.from('fake').toString('base64');
    const r = await run(postScript('c', [{ b64: png, type: 'image/png', name: 'a.png' }], 'hola'));
    expect(r).toMatchObject({ ok: true });
    expect(posted).toEqual([{ text: 'hola', files: 1 }]);
    expect(files[0].name).toBe('a.png');
  });
});
