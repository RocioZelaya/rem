/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: { JPEG: 'jpeg' } }));
jest.mock('expo-file-system', () => ({ Directory: jest.fn(), File: jest.fn(), Paths: {} }));
jest.mock('@/db', () => ({ all: jest.fn(() => []), run: jest.fn(), getKv: jest.fn(), setKv: jest.fn() }));
jest.mock('@/lib/secureStorage', () => ({ secureStorage: { get: jest.fn(), set: jest.fn(), remove: jest.fn() } }));

import { mmss, musicWindow, parseSavedAudios, savedAudioScript, storyLength } from '../brainrot/ig/music';
import { composeOptions, explainIgError, pollPlan, publishVideoStory, uploadFile, uploadTemp, videoFailed } from '../brainrot/stories';

const reply = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 400, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });

describe('stories de video (IG-08, IG-21)', () => {
  it('compose: video silenciado con textos, recortado a 60 s', () => {
    expect(composeOptions({ kind: 'video', uri: 'file:///v.mp4', videoMs: 95000, muted: true, overlayPng: 'file:///t.png' })).toEqual({
      video: 'file:///v.mp4',
      durationMs: 60000,
      removeAudio: true,
      overlayPng: 'file:///t.png',
    });
  });

  it('compose: la música reemplaza el sonido del video y no dura más que el video', () => {
    const o = composeOptions({ kind: 'video', uri: 'v', videoMs: 12000, muted: false, music: { uri: 'm', startMs: 20000, durationMs: 15000 } });
    expect(o.removeAudio).toBe(true);
    expect(o.music).toEqual({ uri: 'm', startMs: 20000, durationMs: 12000 });
    expect(o.overlayPng).toBeUndefined();
  });

  it('compose: foto con música dura lo que el tramo', () => {
    expect(composeOptions({ kind: 'image', uri: 'f.jpg', videoMs: 0, muted: false, music: { uri: 'm', startMs: 0, durationMs: 15000 } })).toEqual({
      image: 'f.jpg',
      durationMs: 15000,
      removeAudio: false,
      music: { uri: 'm', startMs: 0, durationMs: 15000 },
    });
  });

  it('largo de la story y tramo de música', () => {
    expect(storyLength('video', 95000)).toBe(60000);
    expect(storyLength('video', 8000)).toBe(8000);
    expect(storyLength('image', 0, 190000)).toBe(15000);
    expect(storyLength('image', 0, 9000)).toBe(9000);
    // arranca donde se pidió (redondeado a 0,5 s)
    expect(musicWindow(15000, 190000, 20240)).toEqual({ startMs: 20000, durationMs: 15000 });
    // no se pasa del final del tema
    expect(musicWindow(15000, 30000, 25000)).toEqual({ startMs: 15000, durationMs: 15000 });
    expect(musicWindow(15000, 30000, -3000)).toEqual({ startMs: 0, durationMs: 15000 });
    // tema más corto que la story: suena entero
    expect(musicWindow(60000, 20000, 5000)).toEqual({ startMs: 0, durationMs: 20000 });
    expect(mmss(65000)).toBe('1:05');
  });

  it('lee los audios guardados como los devuelve la web', () => {
    const json = {
      items: [
        {
          track: {
            audio_cluster_id: '566877629822555',
            title: 'unemployed cat',
            display_artist: 'koteon',
            cover_artwork_thumbnail_uri: 'https://c/x.jpg',
            progressive_download_url: 'https://cdn/a.mp4',
            duration_in_ms: 79163,
            highlight_start_times_in_ms: [1500, 16500],
          },
        },
        { original_sound: { audio_asset_id: '9', original_audio_title: 'Audio original', ig_artist: { username: 'ana', profile_pic_url: 'https://p' }, progressive_download_url: 'https://cdn/b.mp4' } },
        // sin URL no sirve
        { track: { audio_cluster_id: '1', title: 'x' } },
      ],
      page_info: { more_available: true, next_max_id: 'CUR' },
    };
    const r = parseSavedAudios(json);
    expect(r.cursor).toBe('CUR');
    expect(r.audios).toEqual([
      { id: '566877629822555', title: 'unemployed cat', artist: 'koteon', cover: 'https://c/x.jpg', durationMs: 79163, url: 'https://cdn/a.mp4', highlightMs: 1500 },
      { id: '9', title: 'Audio original', artist: 'ana', cover: 'https://p', durationMs: 0, url: 'https://cdn/b.mp4', highlightMs: 0 },
    ]);
    expect(parseSavedAudios({ items: [], page_info: { more_available: false } })).toEqual({ audios: [], cursor: null });
    expect(savedAudioScript('A"B')).toContain('/api/v1/music/playlist/bookmarked/');
    expect(savedAudioScript('A"B')).toContain('"A\\"B"');
  });

  it('el video se sube como mp4', async () => {
    expect(uploadFile('video')).toMatchObject({ name: 'rem-story.mp4', type: 'video/mp4' });
    expect(uploadFile('image')).toMatchObject({ name: 'rem-story.jpg', type: 'image/jpeg' });
    const sent: { name: string; type: string }[] = [];
    const append = jest.spyOn(FormData.prototype, 'append').mockImplementation((key: string, value: unknown) => {
      if (key === 'fileToUpload') sent.push({ name: (value as { name: string }).name, type: (value as { type: string }).type });
    });
    const f = jest.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve('https://litter.catbox.moe/abc.mp4') })) as unknown as typeof fetch;
    await expect(uploadTemp('file:///s.mp4', f, 0, 'video')).resolves.toEqual({ url: 'https://litter.catbox.moe/abc.mp4', host: 0 });
    expect(sent).toEqual([{ name: 'rem-story.mp4', type: 'video/mp4' }]);
    append.mockRestore();
    const bad = jest.fn(() => Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('') })) as unknown as typeof fetch;
    await expect(uploadTemp('file:///s.mp4', bad, 0, 'video')).rejects.toThrow(/No se pudo subir el video/);
  });

  it('publica con video_url y espera más (con los segundos que lleva)', async () => {
    expect(pollPlan('video')).toEqual({ tries: 60, everyMs: 3000 });
    expect(pollPlan('image')).toEqual({ tries: 20, everyMs: 1500 });
    const urls: string[] = [];
    const statuses = ['IN_PROGRESS', 'IN_PROGRESS', 'FINISHED'];
    const f = jest.fn((url: string) => {
      urls.push(url);
      if (url.includes('/me/media_publish')) return reply({ id: 'post1' });
      if (url.includes('/me/media')) return reply({ id: 'c1' });
      return reply({ status_code: statuses.shift() });
    }) as unknown as typeof fetch;
    const waits: number[] = [];
    const secs: number[] = [];
    const id = await publishVideoStory('https://x/v.mp4', 'tok', () => {}, f, (ms) => Promise.resolve(waits.push(ms)), (s) => secs.push(s));
    expect(id).toBe('post1');
    expect(urls[0]).toContain('video_url=https%3A%2F%2Fx%2Fv.mp4');
    expect(urls[0]).toContain('media_type=STORIES');
    expect(urls[1]).toContain('fields=status_code%2Cstatus');
    expect(waits).toEqual([3000, 3000]);
    expect(secs).toEqual([3, 6]);
  });

  it('errores del video en castellano', async () => {
    const f = jest.fn((url: string) => (url.includes('/me/media?') ? reply({ id: 'c1' }) : reply({ status_code: 'ERROR', status: 'Error: Media upload has failed with error code 2207026' }))) as unknown as typeof fetch;
    await expect(publishVideoStory('u', 't', () => {}, f, () => Promise.resolve())).rejects.toThrow(/no pudo procesar el video \(Media upload/);
    expect(videoFailed()).toBe('Instagram no pudo procesar el video');
    const slow = jest.fn((url: string) => (url.includes('/me/media?') ? reply({ id: 'c1' }) : reply({ status_code: 'IN_PROGRESS' }))) as unknown as typeof fetch;
    await expect(publishVideoStory('u', 't', () => {}, slow, () => Promise.resolve())).rejects.toThrow(/más de 3 minutos/);
    expect(slow).toHaveBeenCalledTimes(61);
    expect(explainIgError('The video duration is too long')).toMatch(/no aceptó el video/);
  });
});
