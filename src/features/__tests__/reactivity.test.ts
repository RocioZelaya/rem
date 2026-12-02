/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
// Reactividad por tabla de la base (GEN-06): la base real (src/db/index.ts) sobre sql.js en memoria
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

import { createElement, type ReactElement } from 'react';
// react-test-renderer viene con jest-expo pero sin tipos
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create, act } = require('react-test-renderer') as { create: (el: ReactElement) => { unmount(): void }; act: (fn: () => void) => void };
import { all, first, getKv, initDb, isStale, onDbWrite, readTables, restore, run, sameValue, setKv, snapshot, track, tx, useQuery, writeKeys } from '@/db';

describe('qué lee y qué escribe cada SQL', () => {
  it('lee tablas de FROM y JOIN', () => {
    expect(readTables('SELECT e.*, g.name FROM expenses e JOIN groups g ON g.id = e.group_id').sort()).toEqual(['expenses', 'groups']);
    expect(readTables('select 1')).toEqual([]);
  });
  it('escrituras por tabla; en kv, por clave cuando se sabe', () => {
    expect(writeKeys('INSERT INTO notes (id) VALUES (?)', ['a'])).toEqual(['notes']);
    expect(writeKeys('INSERT OR IGNORE INTO group_members (a,b) VALUES (?,?)', [])).toEqual(['group_members']);
    expect(writeKeys('  UPDATE events SET title=? WHERE id=?', [])).toEqual(['events']);
    expect(writeKeys('DELETE FROM settlements WHERE id = ?', [])).toEqual(['settlements']);
    expect(writeKeys('REPLACE INTO recipes (id) VALUES (?)', [])).toEqual(['recipes']);
    expect(writeKeys('INSERT INTO kv (key, value) VALUES (?, ?)', ['x', '1'])).toEqual(['kv*', 'kv:x']);
    expect(writeKeys('DELETE FROM kv WHERE key = ?', ['y'])).toEqual(['kv*', 'kv:y']);
    expect(writeKeys("DELETE FROM kv WHERE key LIKE 'x_%'", [])).toEqual(['kv*', 'kv']);
    expect(writeKeys('PRAGMA user_version = 3', [])).toBeNull();
  });
});

describe('invalidación por tabla', () => {
  beforeAll(async () => {
    await initDb();
    run('CREATE TABLE IF NOT EXISTS t_a (id TEXT PRIMARY KEY, v INTEGER)');
    run('CREATE TABLE IF NOT EXISTS t_b (id TEXT PRIMARY KEY, v INTEGER)');
  });

  it('escribir otra tabla no invalida; la misma, sí', () => {
    const { reads } = track(() => all('SELECT * FROM t_a'));
    run('INSERT INTO t_b (id, v) VALUES (?, ?)', ['b1', 1]);
    expect(isStale(reads)).toBe(false);
    run('INSERT INTO t_a (id, v) VALUES (?, ?)', ['a1', 1]);
    expect(isStale(reads)).toBe(true);
  });

  it('kv por clave: otra clave no invalida, la misma sí; leer la tabla entera cae con cualquiera', () => {
    const one = track(() => getKv('k1')).reads;
    const table = track(() => all("SELECT * FROM kv WHERE key LIKE 'k%'")).reads;
    setKv('k2', 'x');
    expect(isStale(one)).toBe(false);
    expect(isStale(table)).toBe(true);
    setKv('k1', 'y');
    expect(isStale(one)).toBe(true);
  });

  it('una consulta sin tabla reconocible cae con cualquier escritura', () => {
    const { reads } = track(() => first('SELECT 1 AS one'));
    expect(reads.unknown).toBe(true);
    run('INSERT INTO t_b (id, v) VALUES (?, ?)', ['b2', 2]);
    expect(isStale(reads)).toBe(true);
  });

  it('deshacer invalida todo', () => {
    const { reads } = track(() => all('SELECT * FROM t_b'));
    const snaps = [snapshot('t_a', 'id = ?', ['a1'])];
    run('DELETE FROM t_a WHERE id = ?', ['a1']);
    expect(isStale(reads)).toBe(false);
    restore(snaps);
    expect(isStale(reads)).toBe(true);
    expect(all('SELECT * FROM t_a')).toHaveLength(1);
  });

  it('una transacción avisa una sola vez, al final', () => {
    const cb = jest.fn();
    const stop = onDbWrite(cb);
    tx(() => {
      run('UPDATE t_a SET v = 2');
      run('UPDATE t_b SET v = 3');
      expect(cb).not.toHaveBeenCalled();
    });
    expect(cb).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('sameValue', () => {
  it('compara filas por valor', () => {
    expect(sameValue([{ a: 1, b: [1, 'x'] }], [{ a: 1, b: [1, 'x'] }])).toBe(true);
    expect(sameValue([{ a: 1 }], [{ a: 2 }])).toBe(false);
    expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameValue(new Map(), new Map())).toBe(false);
    expect(sameValue(null, {})).toBe(false);
  });
});

describe('useQuery', () => {
  beforeAll(async () => {
    await initDb();
    run('CREATE TABLE IF NOT EXISTS t_q (id TEXT PRIMARY KEY, v INTEGER)');
    run('CREATE TABLE IF NOT EXISTS t_other (id TEXT PRIMARY KEY)');
  });

  function mount(query: () => unknown) {
    const seen: unknown[] = [];
    let runs = 0;
    function Probe() {
      seen.push(
        useQuery(() => {
          runs++;
          return query();
        }),
      );
      return null;
    }
    let r!: { unmount(): void };
    act(() => {
      r = create(createElement(Probe));
    });
    return { seen, runs: () => runs, unmount: () => act(() => r.unmount()) };
  }

  it('no relee ni redibuja con escrituras de otras tablas', () => {
    const p = mount(() => all('SELECT * FROM t_q'));
    const runs = p.runs();
    act(() => run('INSERT INTO t_other (id) VALUES (?)', ['o1']));
    expect(p.runs()).toBe(runs);
    expect(p.seen).toHaveLength(1);
    p.unmount();
  });

  it('relee con su tabla; si dio igual, misma referencia y sin redibujar', () => {
    act(() => run('INSERT INTO t_q (id, v) VALUES (?, ?)', ['q1', 1]));
    const p = mount(() => all('SELECT * FROM t_q ORDER BY id'));
    const before = p.seen[p.seen.length - 1];
    act(() => run('UPDATE t_q SET v = 1 WHERE id = ?', ['q1'])); // mismo valor
    expect(p.runs()).toBe(2);
    expect(p.seen).toHaveLength(1);
    expect(p.seen[p.seen.length - 1]).toBe(before);
    act(() => run('UPDATE t_q SET v = 5 WHERE id = ?', ['q1']));
    const after = p.seen[p.seen.length - 1] as { v: number }[];
    expect(after).not.toBe(before);
    expect(after[0].v).toBe(5);
    p.unmount();
  });

  it('desmontada, deja de escuchar', () => {
    const p = mount(() => all('SELECT * FROM t_q'));
    p.unmount();
    const runs = p.runs();
    act(() => run('UPDATE t_q SET v = 9'));
    expect(p.runs()).toBe(runs);
  });
});
