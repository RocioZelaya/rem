import { shortcodeToPk, viewerItemOf } from '../brainrot/ig/media';

jest.mock('@/db', () => ({ getKvJson: jest.fn(), setKv: jest.fn() }));

describe('shortcodeToPk', () => {
  it('decodifica el código en base64 de Instagram', () => {
    expect(shortcodeToPk('A')).toBe('0');
    expect(shortcodeToPk('B')).toBe('1');
    expect(shortcodeToPk('_')).toBe('63');
    expect(shortcodeToPk('BA')).toBe('64');
    expect(shortcodeToPk('C-')).toBe(String(2 * 64 + 62));
  });

  it('da ids más grandes que un number sin perder precisión', () => {
    expect(shortcodeToPk('DAb3xYz_-12')).toBe(
      [...'DAb3xYz_-12'].reduce((n, ch) => n * BigInt(64) + BigInt('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(ch)), BigInt(0)).toString(),
    );
  });

  it('en los códigos privados usa solo los primeros 11 caracteres', () => {
    expect(shortcodeToPk('DAb3xYz_-12EXTRAextra')).toBe(shortcodeToPk('DAb3xYz_-12'));
  });

  it('devuelve null con caracteres inválidos', () => {
    expect(shortcodeToPk('ab$c')).toBeNull();
  });
});

describe('viewerItemOf', () => {
  it('toma video, foto, autor y si está guardado', () => {
    const it = viewerItemOf({
      pk: 123,
      code: 'abc',
      has_viewer_saved: true,
      user: { username: 'luz' },
      video_versions: [{ url: 'v.mp4' }],
      image_versions2: { candidates: [{ url: 'i.jpg' }] },
    });
    expect(it).toMatchObject({ key: '123', pk: '123', code: 'abc', video: 'v.mp4', image: 'i.jpg', author: 'luz', saved: true });
  });

  it('en un carrusel usa el primer video', () => {
    const it = viewerItemOf({
      id: '555_1',
      carousel_media: [{ image_versions2: { candidates: [{ url: 'a.jpg' }] } }, { video_versions: [{ url: 'b.mp4' }], image_versions2: { candidates: [{ url: 'b.jpg' }] } }],
    });
    expect(it).toMatchObject({ pk: '555', video: 'b.mp4', image: 'b.jpg' });
  });
});

describe('stories elegidas', () => {
  it('destildar a alguien lo saca de la fila al instante', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { keepStoriesOf, useIgStore } = require('../brainrot/ig/inbox');
    const reel = (id: string) => ({ userId: id, username: id, avatar: null, items: [] });
    useIgStore.setState({ stories: { a: reel('a'), b: reel('b') } });
    keepStoriesOf(['b']);
    expect(Object.keys(useIgStore.getState().stories)).toEqual(['b']);
  });
});

describe('stories vistas', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { isReelSeen, unseenReels, peopleWithNewStories } = require('../brainrot/ig/inbox');
  const item = (takenAt: number) => ({ id: String(takenAt), takenAt, image: null, video: null, width: 1, height: 1, duration: null });
  const reel = (id: string, ...times: number[]) => ({ userId: id, username: id, avatar: null, items: times.map(item) });

  it('una persona vista desaparece hasta que sube algo nuevo', () => {
    expect(isReelSeen(reel('a', 10, 20), { a: 20 })).toBe(true);
    expect(isReelSeen(reel('a', 10, 20), { a: 10 })).toBe(false);
    expect(isReelSeen(reel('a', 10, 20, 30), { a: 20 })).toBe(false);
  });

  it('la fila muestra solo las no vistas, la más nueva primero', () => {
    const stories = { a: reel('a', 10), b: reel('b', 50), c: reel('c', 30) };
    expect(unseenReels(stories, { b: 50 }).map((r: { userId: string }) => r.userId)).toEqual(['c', 'a']);
  });

  it('no se abre la página de quien no tiene nada nuevo', () => {
    const people = [{ id: '1', username: 'uno' }, { id: '2', username: 'dos' }, { id: '3', username: 'tres' }];
    const tray = [{ id: 1, latest_reel_media: 100 }, { id: 2, latest_reel_media: 200, user: { pk: 2 } }];
    expect(peopleWithNewStories(tray, people, { '1': 100, '2': 150 }).map((p: { id: string }) => p.id)).toEqual(['2']);
  });
});
