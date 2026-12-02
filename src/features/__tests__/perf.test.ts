/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
// La base real (src/db/index.ts) sobre sql.js en memoria, para probar que no relee de más (PEN-07)
jest.mock('@/db/driver', () => ({
  openDriver: async () => {
    const initSqlJs = jest.requireActual('sql.js');
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    const all = (sql: string, params: unknown[] = []) => {
      const st = db.prepare(sql);
      st.bind(params);
      const rows: unknown[] = [];
      while (st.step()) rows.push(st.getAsObject());
      st.free();
      return rows;
    };
    return {
      execSync: (sql: string) => db.exec(sql),
      runSync: (sql: string, params: unknown[] = []) => db.run(sql, params),
      getAllSync: all,
      getFirstSync: (sql: string, params: unknown[] = []) => all(sql, params)[0] ?? null,
      withTransactionSync: (fn: () => void) => {
        db.exec('BEGIN');
        fn();
        db.exec('COMMIT');
      },
    };
  },
}));

import { getKv, initDb, onDbWrite, setKv } from '@/db';
import * as X from '../brainrot/xBudget';
import { petFrame } from '../pet/frame';

describe('base: setKv sin cambios no relee todo (PEN-07)', () => {
  beforeAll(() => initDb());
  it('escribir el mismo valor no avisa; uno distinto sí', () => {
    const writes = jest.fn();
    const stop = onDbWrite(writes);
    setKv('perf_test', 'a');
    expect(writes).toHaveBeenCalledTimes(1);
    setKv('perf_test', 'a');
    setKv('perf_test', 'a');
    expect(writes).toHaveBeenCalledTimes(1);
    setKv('perf_test', 'b');
    expect(writes).toHaveBeenCalledTimes(2);
    expect(getKv('perf_test')).toBe('b');
    stop();
  });
});

describe('X: el reloj de 1 s solo corre con una cuenta regresiva (PEN-07)', () => {
  const t0 = 1_000_000;
  const cfg = { tweetsPerSession: 10, sessionSeconds: 180, cooldownMinutes: 60 };
  it('sin visita o con la visita pausada no hace falta reloj', () => {
    expect(X.clockRunning(X.initialX)).toBe(false);
    expect(X.clockRunning(X.pause(X.start(X.initialX, t0, cfg), t0 + 1000, cfg))).toBe(false);
  });
  it('con la visita corriendo o esperando la próxima, sí', () => {
    const active = X.start(X.initialX, t0, cfg);
    expect(X.clockRunning(active)).toBe(true);
    expect(X.clockRunning(X.end(active, t0 + 1000, cfg))).toBe(true);
  });
});

describe('milo: cuadros (MAS-02, sin redibujar la pantalla)', () => {
  it('parpadea cada 9 tics y si no, mira', () => {
    expect(petFrame('notas', 0, false, false).body).toBe('blink');
    expect(petFrame('notas', 9, false, false).body).toBe('blink');
    expect(petFrame('notas', 4, false, false).body).toBe('idle');
  });
  it('en la agenda camina alternando patitas y al tocarla come y cae la semillita', () => {
    expect(petFrame('agenda', 1, false, true).body).toBe('walk');
    expect(petFrame('agenda', 2, false, true).body).toBe('idle');
    expect(petFrame('agenda', 1, true, false)).toMatchObject({ body: 'eat', seed: 0, yum: 1 });
    expect(petFrame('agenda', 2, true, false)).toMatchObject({ body: 'happy', seed: 1, yum: 1 });
    expect(petFrame('notas', 2, true, false)).toMatchObject({ body: 'happy', seed: 0, yum: 0 });
  });
  it('en fases duerme con zzz de a uno (hasta tres) y tocarla la despierta', () => {
    expect([0, 1, 2, 3].map((t) => petFrame('fases', t, false, false).zzz)).toEqual([1, 2, 3, 4]);
    expect(petFrame('fases', 5, false, false).body).toBe('sleep');
    expect(petFrame('fases', 5, true, false)).toMatchObject({ body: 'idle', zzz: 0 });
  });
  it('diario, libro y gotitas', () => {
    expect([0, 1, 2].map((t) => petFrame('notas', t, false, false).diary)).toEqual([0, 1, 0]);
    expect([0, 1, 6].map((t) => petFrame('lecturas', t, false, false).book)).toEqual([1, 0, 1]);
    expect(petFrame('lecturas', 1, true, false).book).toBe(1);
    // sin tocarla, las gotitas cambian cada dos tics; al tocarla, en cada tic
    expect([0, 1, 2, 3].map((t) => petFrame('plantas', t, false, false).drops)).toEqual([0, 0, 1, 1]);
    expect([0, 1, 2, 3].map((t) => petFrame('plantas', t, true, false).drops)).toEqual([0, 1, 0, 1]);
  });
});
