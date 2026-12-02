import { isStaleMusic, MUSIC_KEEP_MS } from '../music';
import { candidateNear } from '../parse';
import type { IgMessage, IgThreadDetail } from '../parse';
import { keepOnly, lruEvict, pickKeys, pruneNotified, sameThread, staleKeys, sweepOlder, touchOrder, trimThread } from '../threadCache';

// music.ts usa expo-file-system (jest.mock sube solo arriba de los imports)
jest.mock('expo-file-system', () => ({ Directory: jest.fn(), File: jest.fn(), Paths: {} }));

const msg = (id: string, at: number, extra: Partial<IgMessage> = {}): IgMessage => ({
  id,
  at,
  from: 'Ana',
  user: 'ana',
  mine: false,
  text: `t${id}`,
  kind: 'text',
  media: null,
  ratio: null,
  author: null,
  code: null,
  reactions: [],
  ...extra,
});

const thread = (n: number, extra: Partial<IgThreadDetail> = {}): IgThreadDetail => ({
  title: 'Ana',
  handle: 'ana',
  fbid: 'f1',
  me: 'me',
  messages: Array.from({ length: n }, (_, i) => msg(`m${i}`, 1000 + i)),
  older: 'cursor',
  canSend: true,
  ...extra,
});

describe('LRU de chats en memoria', () => {
  it('touchOrder pasa el id al final sin repetirlo', () => {
    expect(touchOrder(['a', 'b', 'c'], 'a')).toEqual(['b', 'c', 'a']);
    expect(touchOrder(['a', 'b'], 'z')).toEqual(['a', 'b', 'z']);
  });

  it('lruEvict saca los usados hace más tiempo hasta quedar en el tope', () => {
    expect(lruEvict(['a', 'b', 'c', 'd'], 2, new Set())).toEqual(['a', 'b']);
    expect(lruEvict(['a', 'b'], 2, new Set())).toEqual([]);
  });

  it('lruEvict nunca saca un chat abierto', () => {
    expect(lruEvict(['a', 'b', 'c', 'd'], 2, new Set(['a']))).toEqual(['b', 'c']);
    // si todos están abiertos, no saca ninguno
    expect(lruEvict(['a', 'b', 'c'], 1, new Set(['a', 'b', 'c']))).toEqual([]);
  });
});

describe('trimThread', () => {
  it('deja los más nuevos y olvida el cursor si recortó', () => {
    const d = trimThread(thread(5), 3);
    expect(d.messages.map((m) => m.id)).toEqual(['m2', 'm3', 'm4']);
    expect(d.older).toBeNull();
  });

  it('sin recorte devuelve el mismo objeto', () => {
    const d = thread(3);
    expect(trimThread(d, 3)).toBe(d);
  });
});

describe('sameThread', () => {
  it('igual aunque sean objetos nuevos', () => {
    expect(sameThread(thread(4), thread(4))).toBe(true);
  });

  it('distinto si cambia la cantidad, el cursor o si se puede escribir', () => {
    expect(sameThread(thread(4), thread(5))).toBe(false);
    expect(sameThread(thread(4), thread(4, { older: null }))).toBe(false);
    expect(sameThread(thread(4), thread(4, { canSend: false }))).toBe(false);
  });

  it('distinto si cambia una reacción, el texto o la foto de un mensaje viejo', () => {
    const base = thread(4);
    const withReaction = { ...base, messages: base.messages.map((m, i) => (i === 0 ? { ...m, reactions: ['❤'] } : m)) };
    const withText = { ...base, messages: base.messages.map((m, i) => (i === 1 ? { ...m, text: 'otro' } : m)) };
    const withMedia = { ...base, messages: base.messages.map((m, i) => (i === 2 ? { ...m, media: 'https://x/y.jpg' } : m)) };
    expect(sameThread(base, withReaction)).toBe(false);
    expect(sameThread(base, withText)).toBe(false);
    expect(sameThread(base, withMedia)).toBe(false);
  });

  it('distinto si un mensaje cambió de id (misma cantidad)', () => {
    const base = thread(3);
    const other = { ...base, messages: [...base.messages.slice(0, 2), msg('nuevo', 5000)] };
    expect(sameThread(base, other)).toBe(false);
  });
});

describe('limpieza de lo guardado', () => {
  it('pickKeys devuelve null si no hay nada que sacar', () => {
    expect(pickKeys({ a: 1, b: 2 }, () => true)).toBeNull();
    expect(pickKeys({ a: 1, b: 2 }, (k) => k === 'a')).toEqual({ a: 1 });
  });

  it('pruneNotified deja ids y nombres de la bandeja', () => {
    const rec = { t1: 1, t2: 2, 'name:Ana': 3, 'name:Bea': 4 };
    expect(pruneNotified(rec, new Set(['t1']), new Set(['Ana']))).toEqual({ t1: 1, 'name:Ana': 3 });
    expect(pruneNotified({ t1: 1, 'name:Ana': 3 }, new Set(['t1']), new Set(['Ana']))).toBeNull();
  });

  it('staleKeys encuentra las filas de chats que no están', () => {
    const rows = ['ig_thread_v2:a', 'ig_thread_v2:b', 'ig_other'];
    expect(staleKeys(rows, 'ig_thread_v2:', new Set(['a']))).toEqual(['ig_thread_v2:b']);
  });

  it('sweepOlder saca lo anotado hace más del tope', () => {
    const m = new Map([
      ['viejo', { at: 0 }],
      ['nuevo', { at: 900 }],
    ]);
    sweepOlder(m, 1000, 500);
    expect([...m.keys()]).toEqual(['nuevo']);
  });

  it('keepOnly deja solo las claves pedidas', () => {
    const m = new Map([
      ['a', 1],
      ['b', 2],
    ]);
    keepOnly(m, new Set(['b']));
    expect([...m.keys()]).toEqual(['b']);
  });
});

describe('miniaturas y caché de música', () => {
  it('candidateNear elige la más chica que llegue al ancho', () => {
    const c = [1080, 720, 480, 320].map((width) => ({ url: `u${width}`, width }));
    expect(candidateNear(c, 360)).toBe('u480');
    expect(candidateNear(c, 2000)).toBe('u1080');
    // sin anchos, la primera (como antes)
    expect(candidateNear([{ url: 'a' }, { url: 'b' }], 360)).toBe('a');
    expect(candidateNear(undefined, 360)).toBeNull();
  });

  it('isStaleMusic borra lo de más de 6 h y no toca lo que no tiene fecha', () => {
    const now = 10 * MUSIC_KEEP_MS;
    expect(isStaleMusic(now - MUSIC_KEEP_MS - 1, now)).toBe(true);
    expect(isStaleMusic(now - 1000, now)).toBe(false);
    expect(isStaleMusic(null, now)).toBe(false);
  });
});
