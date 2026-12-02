/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
jest.mock('@/db', () => ({ all: jest.fn(() => []), run: jest.fn(), getKv: jest.fn(), setKv: jest.fn(), getKvJson: jest.fn((_k: string, d: unknown) => d) }));

import { AppState } from 'react-native';
import { setKv } from '@/db';
import { flushComicsSeen, freshSeen, hasNewComics, markComicSeen, SEEN_SAVE_MS, unseenPosts, useComics, withOpened, type ComicSeen } from '../brainrot/ig/comics';
import { parseProfilePosts, type ViewerItem } from '../brainrot/ig/media';

// Respuesta con la forma de PolarisProfilePostsQuery para otra cuenta (datos inventados)
const node = (pk: string, takenAt: number, extra: Record<string, unknown> = {}) => ({
  pk,
  code: `c${pk}`,
  taken_at: takenAt,
  media_type: 1,
  original_width: 1080,
  original_height: 1350,
  user: { username: 'comiquera', profile_pic_url: 'https://cdn/avatar.jpg' },
  image_versions2: { candidates: [{ url: `https://cdn/${pk}.jpg` }] },
  video_versions: null,
  carousel_media: null,
  timeline_pinned_user_ids: [],
  ...extra,
});
const timeline = (nodes: unknown[]) => ({ data: { xdt_api__v1__feed__user_timeline_graphql_connection: { edges: nodes.map((n) => ({ node: n })), page_info: { has_next_page: false } } } });

describe('cómics: posts de otra cuenta (IG-20)', () => {
  const r = parseProfilePosts(
    timeline([
      node('1', 100, { timeline_pinned_user_ids: ['9'] }),
      node('3', 300, {
        media_type: 8,
        carousel_media: [
          { image_versions2: { candidates: [{ url: 'https://cdn/3a.jpg' }] }, original_width: 1080, original_height: 1080 },
          { image_versions2: { candidates: [{ url: 'https://cdn/3b.jpg' }] }, video_versions: [{ url: 'https://cdn/3b.mp4' }] },
          { image_versions2: { candidates: [{ url: 'https://cdn/3c.jpg' }] } },
        ],
      }),
      node('2', 200, { user: { username: 'otra', profile_pic_url: 'https://cdn/otra.jpg' } }),
    ]),
    'comiquera',
  );

  it('trae fecha, fijado, proporción y la foto de la cuenta', () => {
    expect(r.items.map((i) => [i.pk, i.takenAt, !!i.pinned])).toEqual([
      ['1', 100, true],
      ['3', 300, false],
      ['2', 200, false],
    ]);
    expect(r.items[0].ratio).toBeCloseTo(0.8);
    // un post en colaboración no cambia la foto de la cuenta
    expect(r.avatar).toBe('https://cdn/avatar.jpg');
    expect(r.items.every((i) => i.resolved)).toBe(true);
  });

  it('un carrusel trae todas sus imágenes en orden', () => {
    const c = r.items[1];
    expect(c.slides).toEqual([
      { image: 'https://cdn/3a.jpg', video: null },
      { image: 'https://cdn/3b.jpg', video: 'https://cdn/3b.mp4' },
      { image: 'https://cdn/3c.jpg', video: null },
    ]);
    expect(c.slides?.[0].image).toBe('https://cdn/3a.jpg');
    expect(c.ratio).toBe(1);
    expect(r.items[0].slides).toBeUndefined();
  });

  it('sin datos no rompe', () => {
    expect(parseProfilePosts({ data: null }, 'x')).toEqual({ items: [], cursor: null, avatar: null });
  });
});

describe('cómics: nuevos y vistos', () => {
  const post = (pk: string, takenAt: number, pinned = false) => ({ key: pk, pk, code: pk, video: null, image: null, author: null, from: null, takenAt, pinned }) as ViewerItem;
  const posts = [post('old', 50, true), post('a', 100), post('b', 200), post('c', 300)];

  it('nuevos = más nuevos que lo visto, el más nuevo primero (el fijado va por su fecha)', () => {
    expect(unseenPosts(posts, { at: 0, opened: [] }).map((p) => p.pk)).toEqual(['c', 'b', 'a', 'old']);
    expect(unseenPosts(posts, { at: 100, opened: [] }).map((p) => p.pk)).toEqual(['c', 'b']);
    expect(unseenPosts(posts, { at: 100, opened: ['c'] }).map((p) => p.pk)).toEqual(['b']);
    expect(unseenPosts(undefined, undefined)).toEqual([]);
  });

  it('al elegir una cuenta, solo cuentan como nuevos los posts de las últimas 2 semanas', () => {
    const now = 1_800_000_000_000;
    const s = freshSeen(now);
    const recent = post('r', now / 1000 - 3 * 86400);
    const old = post('o', now / 1000 - 20 * 86400);
    expect(unseenPosts([recent, old], s).map((p) => p.pk)).toEqual(['r']);
  });

  it('abrir uno lo saca de nuevos; si ya viste todo hasta él, "visto hasta" avanza', () => {
    let s: ComicSeen = { at: 100, opened: [] };
    s = withOpened(s, posts[3], posts); // abre el más nuevo: queda suelto
    expect(s).toEqual({ at: 100, opened: ['c'] });
    expect(unseenPosts(posts, s).map((p) => p.pk)).toEqual(['b']);
    s = withOpened(s, posts[2], posts); // abre el que faltaba: visto hasta el más nuevo
    expect(s).toEqual({ at: 300, opened: [] });
    expect(unseenPosts(posts, s)).toEqual([]);
    // abrir uno ya visto no cambia nada
    expect(withOpened(s, posts[1], posts)).toEqual(s);
  });

  it('el puntito: alguna cuenta elegida con algo nuevo', () => {
    const people = [{ id: '1', username: 'u', name: '', avatar: null }];
    expect(hasNewComics(people, { '1': posts }, { '1': { at: 300, opened: [] } })).toBe(false);
    expect(hasNewComics(people, { '1': posts }, { '1': { at: 200, opened: [] } })).toBe(true);
    // lo de una cuenta que ya no está elegida no cuenta
    expect(hasNewComics([], { '1': posts }, {})).toBe(false);
  });
});

describe('cómics: lo visto se guarda agrupado (IG-20, deslizar fluido)', () => {
  const item = (pk: string, takenAt: number) => ({ key: pk, code: pk, pk, video: null, image: null, author: null, takenAt }) as ViewerItem;
  const list = [item('a', 200), item('b', 300), item('c', 400)];
  const seenWrites = () => (setKv as jest.Mock).mock.calls.filter(([k]) => k === 'ig_comics_seen');

  beforeEach(() => {
    jest.useFakeTimers();
    (setKv as jest.Mock).mockClear();
    useComics.setState({ posts: { '1': list }, seen: { '1': { at: 100, opened: [] } } });
  });
  afterEach(() => jest.useRealTimers());

  it('marca al instante en memoria y escribe una sola vez al quedarse quieta', () => {
    markComicSeen('1', list[2]);
    markComicSeen('1', list[1]);
    expect(useComics.getState().seen['1'].opened).toEqual(['c', 'b']);
    expect(seenWrites()).toHaveLength(0);
    jest.advanceTimersByTime(SEEN_SAVE_MS);
    expect(seenWrites()).toHaveLength(1);
    expect(JSON.parse(seenWrites()[0][1])['1'].opened).toEqual(['c', 'b']);
  });

  it('al volver a la lista se escribe ya, y no de nuevo después', () => {
    markComicSeen('1', list[0]);
    flushComicsSeen();
    expect(seenWrites()).toHaveLength(1);
    jest.advanceTimersByTime(SEEN_SAVE_MS * 2);
    expect(seenWrites()).toHaveLength(1);
    flushComicsSeen();
    expect(seenWrites()).toHaveLength(1);
  });

  it('al pasar a segundo plano se escribe ya (si Android cierra rem, no se pierde)', () => {
    const listeners = (AppState.addEventListener as jest.Mock).mock.calls.filter(([e]) => e === 'change').map(([, fn]) => fn as (s: string) => void);
    expect(listeners.length).toBeGreaterThan(0);
    markComicSeen('1', list[2]);
    expect(seenWrites()).toHaveLength(0);
    listeners.forEach((fn) => fn('background'));
    expect(seenWrites()).toHaveLength(1);
  });
});
