import { summarizeStats } from '../kindle/koreader';
import { plainPath, safeFileName } from '../kindle/names';
import { interleaveSdrs } from '../kindle/scan';
import { fileUri } from '../kindle/shareUri';
import { withTimeout } from '../kindle/timeout';

describe('kindle: arreglos del audit v3.17', () => {
  it('summarizeStats con 60k páginas es lineal y suma bien', () => {
    const books = [1, 2, 3].map((id) => ({ id, md5: `m${id}`, title: `t${id}`, authors: '', pages: 100, last_open: 0, total_read_time: null }));
    const pages = Array.from({ length: 60000 }, (_, i) => ({ id_book: (i % 3) + 1, page: (i % 100) + 1, start_time: 1_700_000_000 + i, duration: 2, total_pages: 100 }));
    const t = Date.now();
    const out = summarizeStats(books as Parameters<typeof summarizeStats>[0], pages as Parameters<typeof summarizeStats>[1]);
    expect(Date.now() - t).toBeLessThan(2000);
    expect(out.find((b) => b.md5 === 'm1')?.totalReadSec).toBe(40000);
  });

  it('nombres con # o % se limpian y las rutas se decodifican enteras', () => {
    expect(safeFileName('Vol #3: 100%.pdf')).toBe('Vol _3_ 100_.pdf');
    expect(plainPath('file:///data/cache/kindle-send/1-1/Vol%20%233.pdf')).toBe('/data/cache/kindle-send/1-1/Vol #3.pdf');
    expect(plainPath('file:///a/raro%E0.pdf')).toBe('/a/raro%E0.pdf');
  });

  it('iOS: la ruta compartida codifica # por tramo', () => {
    expect(fileUri('/private/x/Vol #3.epub', 'ios')).toBe('file:///private/x/Vol%20%233.epub');
  });

  it('.sdr alternados: con docsettings lleno igual entran los de al lado de los libros', () => {
    const meta = Array.from({ length: 500 }, (_, i) => `/d/${i}.sdr`);
    const scan = ['/b/a.sdr', '/b/b.sdr', '/d/0.sdr'];
    const out = interleaveSdrs(meta, scan, 400);
    expect(out).toHaveLength(400);
    expect(out).toEqual(expect.arrayContaining(['/b/a.sdr', '/b/b.sdr']));
    expect(new Set(out).size).toBe(400);
  });

  it('conectar con tope: rechaza a tiempo y cierra la conexión que llega tarde', async () => {
    jest.useFakeTimers();
    const late = jest.fn();
    let resolve!: (v: string) => void;
    const p = withTimeout(new Promise<string>((r) => (resolve = r)), 8000, () => new Error('no contesta'), late);
    jest.advanceTimersByTime(8000);
    await expect(p).rejects.toThrow('no contesta');
    resolve('cliente');
    await Promise.resolve();
    await Promise.resolve();
    expect(late).toHaveBeenCalledWith('cliente');
    jest.useRealTimers();
    await expect(withTimeout(Promise.resolve(1), 8000, () => new Error('x'))).resolves.toBe(1);
  });
});
