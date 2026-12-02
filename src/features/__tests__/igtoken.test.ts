import { secureStorage } from '@/lib/secureStorage';
import { freshToken } from '../brainrot/instagram';

jest.mock('@/lib/secureStorage', () => ({ secureStorage: { get: jest.fn(), set: jest.fn(), remove: jest.fn() } }));

const DAY = 86400000;
const get = secureStorage.get as jest.Mock;
const set = secureStorage.set as jest.Mock;

const stored = (savedAgo: number, expiresIn: number) =>
  JSON.stringify({ token: 'viejo', savedAt: Date.now() - savedAgo, expiresAt: Date.now() + expiresIn, username: 'ana' });

describe('renovación del token de Instagram (INT-04)', () => {
  let fetchMock: jest.Mock;
  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock = jest.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ access_token: 'nuevo', expires_in: 60 * 86400 }),
      json: async () => ({ access_token: 'nuevo', expires_in: 60 * 86400 }),
    }));
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('sin token no hace nada', async () => {
    get.mockResolvedValue(null);
    expect(await freshToken()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('un token renovado hace menos de un día no se toca', async () => {
    get.mockResolvedValue(stored(2 * 3600000, 59 * DAY));
    expect((await freshToken())?.token).toBe('viejo');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('con más de un día se renueva aunque falten muchos días para vencer', async () => {
    get.mockResolvedValue(stored(3 * DAY, 50 * DAY));
    const t = await freshToken();
    expect(t?.token).toBe('nuevo');
    expect(t?.username).toBe('ana');
    expect(t!.expiresAt).toBeGreaterThan(Date.now() + 59 * DAY);
    expect(String(fetchMock.mock.calls[0][0])).toContain('refresh_access_token');
    expect(JSON.parse(set.mock.calls[0][1]).token).toBe('nuevo');
  });

  it('dos pedidos juntos (abrir rem y publicar) renuevan una sola vez', async () => {
    get.mockResolvedValue(stored(3 * DAY, 50 * DAY));
    const [a, b] = await Promise.all([freshToken(), freshToken()]);
    expect(a?.token).toBe('nuevo');
    expect(b?.token).toBe('nuevo');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('si Meta lo rechaza (vencido) tira el error y no guarda nada', async () => {
    get.mockResolvedValue(stored(70 * DAY, -10 * DAY));
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ error: { message: 'Session has expired', code: 190 } }),
      json: async () => ({ error: { message: 'Session has expired', code: 190 } }),
    });
    await expect(freshToken()).rejects.toThrow(/expired/);
    expect(set).not.toHaveBeenCalled();
  });
});
