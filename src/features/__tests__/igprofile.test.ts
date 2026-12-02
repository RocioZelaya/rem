/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: { JPEG: 'jpeg' } }));
jest.mock('@/db', () => ({ all: jest.fn(() => []), run: jest.fn(), getKv: jest.fn(), setKv: jest.fn(), getKvJson: jest.fn((_k: string, d: unknown) => d) }));
jest.mock('@/lib/secureStorage', () => ({ secureStorage: { get: jest.fn(), set: jest.fn(), remove: jest.fn() } }));

import { parseProfilePosts } from '../brainrot/ig/media';
import { parseArchiveDays, parseHighlights, parseProfile, parseStories } from '../brainrot/ig/parse';
import { postCropFor, publishPost } from '../brainrot/stories';

// Respuestas con la forma de las de instagram.com (datos inventados)
describe('perfil de instagram (IG-17)', () => {
  it('lee foto, nombre, bio, contadores y si hay story', () => {
    const p = parseProfile({
      data: {
        user: {
          pk: '42',
          username: 'yo',
          full_name: 'rem',
          biography: '🦦',
          profile_pic_url: 'https://cdn/chica.jpg',
          hd_profile_pic_url_info: { url: 'https://cdn/grande.jpg' },
          follower_count: 992,
          following_count: 2080,
          media_count: 11,
          latest_reel_media: 1793508352,
        },
      },
    });
    expect(p).toEqual({ id: '42', username: 'yo', name: 'rem', bio: '🦦', avatar: 'https://cdn/grande.jpg', followers: 992, following: 2080, posts: 11, storyAt: 1793508352 });
    expect(parseProfile({ data: { user: null } })).toBeNull();
    expect(parseProfile(null)).toBeNull();
  });

  it('posts del perfil para la grilla, con cursor solo si hay más', () => {
    const r = parseProfilePosts({
      data: {
        xdt_api__v1__feed__user_timeline_graphql_connection: {
          edges: [
            { node: { pk: '3984794349922929494', code: 'DdM1VlSI8tW', user: { username: 'yo' }, carousel_media: [{ image_versions2: { candidates: [{ url: 'https://cdn/1.jpg' }] } }] } },
            { node: { pk: '5', code: 'abc', user: { username: 'yo' }, video_versions: [{ url: 'https://cdn/v.mp4' }], image_versions2: { candidates: [{ url: 'https://cdn/t.jpg' }] } } },
            { node: null },
          ],
          page_info: { end_cursor: 'c1', has_next_page: true },
        },
      },
    });
    expect(r.items.map((i) => [i.pk, i.code, i.image, i.video])).toEqual([
      ['3984794349922929494', 'DdM1VlSI8tW', 'https://cdn/1.jpg', null],
      ['5', 'abc', 'https://cdn/t.jpg', 'https://cdn/v.mp4'],
    ]);
    expect(r.cursor).toBe('c1');
    expect(parseProfilePosts({ data: { xdt_api__v1__feed__user_timeline_graphql_connection: { edges: [], page_info: { end_cursor: 'x', has_next_page: false } } } }).cursor).toBeNull();
  });
});

describe('destacadas (IG-18)', () => {
  it('la bandeja trae id, nombre y portada en orden', () => {
    const h = parseHighlights({
      data: {
        highlights: {
          edges: [
            { node: { id: 'highlight:1', title: 'viajes', cover_media: { cropped_image_version: { url: 'https://cdn/c1.jpg' } } } },
            { node: { id: 'highlight:2', title: null, cover_media: null } },
            { node: {} },
          ],
        },
      },
    });
    expect(h).toEqual([
      { id: 'highlight:1', title: 'viajes', cover: 'https://cdn/c1.jpg' },
      { id: 'highlight:2', title: '', cover: null },
    ]);
  });

  it('el reel de una destacada guarda su nombre; el pk sale del id (los números de la REST pierden dígitos)', () => {
    const r = parseStories({
      data: {
        xdt_api__v1__feed__reels_media: {
          reels_media: [
            {
              id: 'highlight:18111950095009126',
              title: 'coven',
              user: { username: 'yo' },
              items: [{ id: '4020559205407175129_42', pk: 4020559205407175000, taken_at: 100, image_versions2: { candidates: [{ url: 'https://cdn/s.jpg' }] } }],
            },
          ],
        },
      },
    });
    expect(r[0]).toMatchObject({ userId: 'highlight:18111950095009126', title: 'coven', username: 'yo' });
    expect(r[0].items[0].pk).toBe('4020559205407175129');
  });

  it('días del archivo, los más nuevos primero', () => {
    const d = parseArchiveDays({
      items: [
        { id: 'archiveDay:1', timestamp: 100, latest_reel_media: 150, media_count: 2 },
        { id: 'archiveDay:2', timestamp: 300, media_count: 1 },
        { timestamp: 50 },
      ],
    });
    expect(d).toEqual([
      { id: 'archiveDay:2', at: 300, count: 1 },
      { id: 'archiveDay:1', at: 150, count: 2 },
    ]);
    expect(parseArchiveDays(undefined)).toEqual([]);
  });
});

describe('crear post (IG-19)', () => {
  it('recorta a lo que acepta el feed (4:5 a 1,91:1)', () => {
    expect(postCropFor(1080, 1920)).toEqual({ originX: 0, originY: 285, width: 1080, height: 1350 });
    expect(postCropFor(4000, 1000)).toEqual({ originX: 1045, originY: 0, width: 1910, height: 1000 });
    expect(postCropFor(1080, 1080)).toEqual({ originX: 0, originY: 0, width: 1080, height: 1080 });
  });

  it('publica con el texto y sin media_type (es un post, no una story)', async () => {
    const urls: string[] = [];
    const reply = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
    const f = jest.fn((url: string) => {
      urls.push(url);
      if (url.includes('/me/media_publish')) return reply({ id: 'p1' });
      if (url.includes('/me/media')) return reply({ id: 'c1' });
      return reply({ status_code: 'FINISHED' });
    }) as unknown as typeof fetch;
    await expect(publishPost('https://x/y.jpg', ' hola ✿ ', 'tok', () => {}, f, () => Promise.resolve())).resolves.toBe('p1');
    const create = new URL(urls[0]).searchParams;
    expect(create.get('caption')).toBe('hola ✿');
    expect(create.get('media_type')).toBeNull();
    expect(create.get('image_url')).toBe('https://x/y.jpg');
  });
});
