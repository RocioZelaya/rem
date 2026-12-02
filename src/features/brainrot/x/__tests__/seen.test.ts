import { flushSeen, isSeen, markSeen, MIN_FEED, pickFresh, pruneSeen, resetSeenForTests, SEEN_MAX, seenCount } from '../seen';

// jest.mock sube arriba de los imports: lo que usa adentro tiene que llamarse mock…
const mockKv: Record<string, string> = {};
jest.mock('@/db', () => ({
  getKvJson: (k: string, f: unknown) => (k in mockKv ? JSON.parse(mockKv[k]) : f),
  setKv: (k: string, v: string) => {
    mockKv[k] = v;
  },
}));

const DAY = 24 * 60 * 60 * 1000;
const tw = (id: string) => ({ id });
const ids = (l: { id: string }[]) => l.map((t) => t.id);
/** "Para vos" de x.com: casi siempre empieza con los mismos tweets */
const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => tw(String(from + i)));
const kv = mockKv;

beforeEach(() => {
  for (const k of Object.keys(kv)) delete kv[k];
  resetSeenForTests();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

describe('tweets ya vistos en el feed de X (X-21)', () => {
  it('primero los no vistos, en el orden de X, y el recorte va después de filtrar', () => {
    const seen = new Set(['1', '2', '3']);
    expect(ids(pickFresh(page(1, 8), (id) => seen.has(id), 4))).toEqual(['4', '5', '6', '7']);
  });

  it('si no alcanzan los nuevos, completa con los ya vistos al final (nunca vacío)', () => {
    const seen = new Set(['1', '2', '3', '4']);
    expect(ids(pickFresh(page(1, 5), (id) => seen.has(id), 4))).toEqual(['5', '1', '2', '3']);
  });

  it('con tope alto (200) y X mandando pocos, no agrega vistos si hay al menos MIN_FEED nuevos', () => {
    const seen = new Set(['1', '2']);
    const out = ids(pickFresh(page(1, 28), (id) => seen.has(id), 200));
    expect(out).toHaveLength(26);
    expect(out).not.toContain('1');
    // con solo 3 nuevos se completa hasta MIN_FEED
    const many = new Set(ids(page(1, 25)));
    expect(ids(pickFresh(page(1, 28), (id) => many.has(id), 200))).toEqual(['26', '27', '28', ...ids(page(1, MIN_FEED - 3))]);
  });

  it('un retweet de un original ya visto cuenta como visto (trae el id del original)', () => {
    markSeen(['100']);
    const rt = { id: '100', retweetedBy: 'alguien' };
    expect(ids(pickFresh([rt, tw('200')], isSeen, 1))).toEqual(['200']);
  });

  it('dos recargas seguidas no repiten lo que vio', () => {
    const limit = 10;
    // 1ª recarga: X manda 30 (se piden más de los que se muestran); ve los 10
    const first = pickFresh(page(1, 30), isSeen, limit);
    markSeen(ids(first));
    // 2ª recarga: X vuelve a mandar casi lo mismo, con algunos nuevos
    const second = pickFresh([...page(1, 25), ...page(500, 5)], isSeen, limit);
    expect(ids(second).some((id) => ids(first).includes(id))).toBe(false);
    markSeen(ids(second));
    const third = pickFresh([...page(1, 25), ...page(500, 5)], isSeen, limit);
    expect(ids(third).filter((id) => [...ids(first), ...ids(second)].includes(id))).toEqual([]);
  });

  it('borra lo de más de 3 días y deja como mucho SEEN_MAX, los más recientes', () => {
    const now = Date.now();
    const s = (ms: number) => Math.floor(ms / 1000);
    expect(Object.keys(pruneSeen({ viejo: s(now - 4 * DAY), nuevo: s(now - DAY) }, now))).toEqual(['nuevo']);
    const many = Object.fromEntries(Array.from({ length: SEEN_MAX + 10 }, (_, i) => [String(i), s(now) - i]));
    const kept = pruneSeen(many, now);
    expect(Object.keys(kept)).toHaveLength(SEEN_MAX);
    expect(kept['0']).toBeDefined();
    expect(kept[String(SEEN_MAX + 9)]).toBeUndefined();
  });

  it('guarda un rato después (no con cada tarjeta) y lo recupera al volver a abrir', () => {
    markSeen(['1']);
    markSeen(['2']);
    expect(kv.x_seen_ids).toBeUndefined();
    jest.advanceTimersByTime(5000);
    expect(Object.keys(JSON.parse(kv.x_seen_ids))).toEqual(['1', '2']);
    resetSeenForTests();
    expect(isSeen('1')).toBe(true);
    expect(seenCount()).toBe(2);
  });

  it('al cargar también recorta lo vencido', () => {
    kv.x_seen_ids = JSON.stringify({ a: Math.floor((Date.now() - 5 * DAY) / 1000), b: Math.floor(Date.now() / 1000) });
    expect(isSeen('a')).toBe(false);
    expect(seenCount()).toBe(1);
    flushSeen();
    expect(Object.keys(JSON.parse(kv.x_seen_ids))).toEqual(['b']);
  });
});
