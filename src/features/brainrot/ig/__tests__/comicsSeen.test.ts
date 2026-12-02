/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
const mockKv = new Map<string, string>();
jest.mock('@/db', () => ({
  all: jest.fn(() => []),
  run: jest.fn(),
  getKv: jest.fn((k: string) => mockKv.get(k) ?? null),
  setKv: jest.fn((k: string, v: string) => mockKv.set(k, v)),
  getKvJson: jest.fn((k: string, d: unknown) => (mockKv.has(k) ? JSON.parse(mockKv.get(k)!) : d)),
}));

import { run } from '@/db';
import { freshSeen, hydrateComics, markComicSeen, resetComics, unseenPosts, useComics } from '../comics';
import { COMICS_KEEP, resetIgData } from '../inbox';
import { imageNear } from '../media';
import type { ViewerItem } from '../media';

const NOW = 1_800_000_000_000;
const post = (pk: string, takenAt: number) => ({ key: pk, pk, code: pk, video: null, image: null, author: null, from: null, takenAt }) as ViewerItem;

beforeEach(() => {
  mockKv.clear();
  resetComics();
  jest.clearAllMocks();
});

describe('cómics: lo visto sobrevive a cerrar sesión (IG-20, v3.28)', () => {
  it('cerrar sesión conserva las cuentas, lo visto y lo leído de cómics', () => {
    resetIgData();
    const call = (run as jest.Mock).mock.calls.find(([sql]) => String(sql).startsWith('DELETE FROM kv'));
    expect(call).toBeDefined();
    expect(call![1]).toEqual(expect.arrayContaining(['ig_comics_people', 'ig_comics_seen', 'ig_comics_cache']));
    expect(COMICS_KEEP).toEqual(['ig_comics_people', 'ig_comics_seen', 'ig_comics_cache']);
    // tantos "?" como claves conservadas
    expect((String(call![0]).match(/\?/g) ?? []).length).toBe(call![1].length);
  });

  it('una cuenta elegida sin nada visto cuenta como recién elegida (no todos sus posts como nuevos)', () => {
    mockKv.set('ig_comics_people', JSON.stringify([{ id: 'a', username: 'a' }, { id: 'b', username: 'b' }]));
    mockKv.set('ig_comics_seen', JSON.stringify({ b: { at: 500, opened: [] } }));
    const old = Math.floor(NOW / 1000) - 30 * 24 * 3600;
    const recent = Math.floor(NOW / 1000) - 24 * 3600;
    mockKv.set('ig_comics_cache', JSON.stringify({ at: 1, posts: { a: [post('viejo', old), post('nuevo', recent)] } }));
    hydrateComics(NOW);
    const { seen, posts } = useComics.getState();
    expect(seen.a).toEqual(freshSeen(NOW));
    expect(seen.b).toEqual({ at: 500, opened: [] });
    expect(unseenPosts(posts.a, seen.a).map((p) => p.pk)).toEqual(['nuevo']);
    // se guarda para la próxima
    expect(JSON.parse(mockKv.get('ig_comics_seen')!).a).toEqual(freshSeen(NOW));
  });

  it('si no faltaba nada, no reescribe lo visto', () => {
    mockKv.set('ig_comics_people', JSON.stringify([{ id: 'b', username: 'b' }]));
    mockKv.set('ig_comics_seen', JSON.stringify({ b: { at: 500, opened: [] } }));
    hydrateComics(NOW);
    expect(mockKv.get('ig_comics_seen')).toBe(JSON.stringify({ b: { at: 500, opened: [] } }));
  });

  it('"ya lo leí" marca solo ese post y lo escribe al instante', () => {
    mockKv.set('ig_comics_people', JSON.stringify([{ id: 'a', username: 'a' }]));
    mockKv.set('ig_comics_seen', JSON.stringify({ a: { at: 100, opened: [] } }));
    mockKv.set('ig_comics_cache', JSON.stringify({ at: 1, posts: { a: [post('x', 200), post('y', 300)] } }));
    hydrateComics(NOW);
    markComicSeen('a', post('y', 300), true);
    const saved = JSON.parse(mockKv.get('ig_comics_seen')!);
    expect(saved.a).toEqual({ at: 100, opened: ['y'] });
    expect(unseenPosts(useComics.getState().posts.a, useComics.getState().seen.a).map((p) => p.pk)).toEqual(['x']);
  });

  it('después de cerrar sesión, lo visto se vuelve a leer de lo guardado', () => {
    mockKv.set('ig_comics_people', JSON.stringify([{ id: 'a', username: 'a' }]));
    mockKv.set('ig_comics_seen', JSON.stringify({ a: { at: 100, opened: [] } }));
    hydrateComics(NOW);
    markComicSeen('a', post('z', 50));
    resetComics();
    expect(useComics.getState().hydrated).toBe(false);
    hydrateComics(NOW);
    expect(useComics.getState().seen.a).toEqual({ at: 100, opened: [] });
  });
});

describe('portada de cómics en ~1080 px', () => {
  const m = (ws: (number | undefined)[]) => ({ image_versions2: { candidates: ws.map((w) => ({ url: `u${w}`, width: w })) } });
  it('la más chica que llegue a 1080', () => {
    expect(imageNear(m([1440, 1080, 750, 320]), 1080)).toBe('u1080');
    expect(imageNear(m([320, 1440, 1170]), 1080)).toBe('u1170');
  });
  it('si ninguna llega, la más grande; sin anchos, la primera; sin fotos, null', () => {
    expect(imageNear(m([640, 750, 320]), 1080)).toBe('u750');
    expect(imageNear(m([undefined, undefined]), 1080)).toBe('uundefined');
    expect(imageNear({}, 1080)).toBeNull();
  });
});
