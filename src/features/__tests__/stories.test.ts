/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: { JPEG: 'jpeg' } }));
jest.mock('@/db', () => ({ all: jest.fn(() => []), run: jest.fn(), getKv: jest.fn(), setKv: jest.fn() }));
jest.mock('@/lib/secureStorage', () => ({ secureStorage: { get: jest.fn(), set: jest.fn(), remove: jest.fn() } }));

import { cropFor, explainIgError, publishStory, uploadTemp } from '../brainrot/stories';

const reply = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 400, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });

describe('stories', () => {
  it('recorte 9:16 centrado', () => {
    expect(cropFor(4000, 3000)).toEqual({ originX: 1156, originY: 0, width: 1688, height: 3000 });
    expect(cropFor(1080, 2400)).toEqual({ originX: 0, originY: 240, width: 1080, height: 1920 });
  });

  it('crea, espera y publica', async () => {
    const calls: string[] = [];
    const statuses = ['IN_PROGRESS', 'FINISHED'];
    const f = jest.fn((url: string, init?: { method?: string }) => {
      calls.push(`${init?.method} ${url.split('?')[0].split('/v24.0/')[1]}`);
      if (url.includes('/me/media_publish')) return reply({ id: 'post1' });
      if (url.includes('/me/media')) return reply({ id: 'c1' });
      return reply({ status_code: statuses.shift() });
    }) as unknown as typeof fetch;
    const steps: string[] = [];
    const id = await publishStory('https://x/y.jpg', 'tok', (s) => steps.push(s), f, () => Promise.resolve());
    expect(id).toBe('post1');
    expect(calls).toEqual(['POST me/media', 'GET c1', 'GET c1', 'POST me/media_publish']);
    expect(steps).toEqual(['procesando', 'publicando', 'publicada']);
  });

  it('explica el error de permisos', async () => {
    const f = jest.fn(() => reply({ error: { message: 'Application does not have permission', code: 10 } }, false)) as unknown as typeof fetch;
    await expect(publishStory('u', 't', () => {}, f, () => Promise.resolve())).rejects.toThrow(/instagram_business_content_publish/);
    expect(explainIgError('Session has expired', 190)).toMatch(/venció/);
  });

  it('subida temporal devuelve la URL', async () => {
    const f = jest.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve('https://litter.catbox.moe/abc.jpg\n') })) as unknown as typeof fetch;
    await expect(uploadTemp('file:///a.jpg', f)).resolves.toEqual({ url: 'https://litter.catbox.moe/abc.jpg', host: 0 });
    const bad = jest.fn(() => Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('') })) as unknown as typeof fetch;
    await expect(uploadTemp('file:///a.jpg', bad)).rejects.toThrow(/No se pudo subir/);
  });

  it('si litterbox devuelve una página de error, usa el respaldo', async () => {
    const f = jest.fn((url: string) =>
      url.includes('litterbox')
        ? Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('<!doctype html><title>500</title>') })
        : Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ success: true, files: [{ url: 'https://o.uguu.se/x.jpg' }] })) }),
    ) as unknown as typeof fetch;
    await expect(uploadTemp('file:///a.jpg', f)).resolves.toEqual({ url: 'https://o.uguu.se/x.jpg', host: 1 });
  });

  it('una página web en vez de JSON da un error claro', async () => {
    const f = jest.fn(() => Promise.resolve({ ok: false, status: 502, text: () => Promise.resolve('<html>Bad gateway</html>') })) as unknown as typeof fetch;
    await expect(publishStory('u', 't', () => {}, f, () => Promise.resolve())).rejects.toThrow(/página web.*502/);
  });
});
