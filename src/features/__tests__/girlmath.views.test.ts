import { openFake } from './sqlFake';
import { expenses, groups, ME, people } from '@/db/girlmath';
import { money } from '../girlmath/balances';
import { groupByYearMonth, withMonths } from '../girlmath/byPeriod';
import { monthStatus, shareOf, statusLabel, type MonthExpense, type MonthSettlement } from '../girlmath/monthStatus';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

const ANA = 'ana';
const BEA = 'bea';
/** Gasto dividido en partes iguales entre `among` */
const ex = (group_id: string, date: string, amount: number, paid_by: string, among: string[]): MonthExpense => ({
  group_id,
  date,
  amount,
  paid_by,
  shares: among.map((p) => ({ person_id: p, amount: amount / among.length })),
});
const pay = (group_id: string, date: string, from_id: string, to_id: string, amount: number): MonthSettlement => ({
  group_id,
  date,
  from_id,
  to_id,
  amount,
});

describe('monthStatus (GM-06)', () => {
  const oct = ex('g', '2026-10-10', 1000, ANA, [ME, ANA]); // debo 500
  const nov = ex('g', '2026-11-03', 600, ME, [ME, ANA]); // me deben 300

  it('un mes de signo contrario cancela FIFO al más viejo', () => {
    expect(monthStatus([oct, nov], [], ME)).toEqual({ '2026-10': { owes: 200, owed: 0 } });
  });

  it('los pagos cancelan en orden de fecha', () => {
    expect(monthStatus([oct, nov], [pay('g', '2026-11-15', ME, ANA, 200)], ME)).toEqual({});
    // un pago parcial deja lo que falta en el mes más viejo
    expect(monthStatus([oct], [pay('g', '2026-10-20', ME, ANA, 100)], ME)).toEqual({ '2026-10': { owes: 400, owed: 0 } });
  });

  it('un pago de más queda en el mes del pago', () => {
    expect(monthStatus([oct, nov], [pay('g', '2026-12-01', ME, ANA, 300)], ME)).toEqual({ '2026-12': { owes: 0, owed: 100 } });
  });

  it('un pago anterior a los gastos del mismo mes igual los cancela', () => {
    expect(monthStatus([ex('g', '2026-10-25', 1000, ANA, [ME, ANA])], [pay('g', '2026-10-01', ME, ANA, 500)], ME)).toEqual({});
  });

  it('con persona, es el estado de esa persona', () => {
    expect(monthStatus([oct, nov], [], ANA)).toEqual({ '2026-10': { owes: 0, owed: 200 } });
    expect(monthStatus([oct, nov], [], BEA)).toEqual({});
  });

  it('los grupos no se cancelan entre sí; en el mismo mes se ven los dos lados', () => {
    const otro = ex('h', '2026-11-20', 600, ME, [ME, BEA]);
    expect(monthStatus([oct, otro], [], ME)).toEqual({ '2026-10': { owes: 500, owed: 0 }, '2026-11': { owes: 0, owed: 300 } });
    expect(monthStatus([oct, ex('h', '2026-10-20', 200, ME, [ME, BEA])], [], ME)).toEqual({ '2026-10': { owes: 500, owed: 100 } });
  });

  it('los meses del mismo signo se acumulan hasta que algo los cancela', () => {
    const dic = ex('g', '2026-12-01', 400, ANA, [ME, ANA]); // debo 200 más
    const ene = ex('g', '2027-01-05', 1400, ME, [ME, ANA]); // me deben 700
    expect(monthStatus([oct, dic, ene], [], ME)).toEqual({});
    expect(monthStatus([oct, dic, ex('g', '2027-01-05', 1000, ME, [ME, ANA])], [], ME)).toEqual({ '2026-12': { owes: 200, owed: 0 } });
  });

  it('una persona que solo pagó también tiene estado', () => {
    expect(monthStatus([ex('g', '2026-10-10', 1000, BEA, [ME, ANA])], [], BEA)).toEqual({ '2026-10': { owes: 0, owed: 1000 } });
  });

  it('textos del encabezado', () => {
    expect(statusLabel({ owes: 4100, owed: 0 }, money)).toBe('debés $4.100');
    expect(statusLabel({ owes: 0, owed: 2000 }, money)).toBe('te deben $2.000');
    expect(statusLabel({ owes: 4100, owed: 2000 }, money)).toBe('debés $4.100 · te deben $2.000');
    expect(statusLabel({ owes: 0.001, owed: 0 }, money)).toBe('saldado ✓');
    expect(statusLabel(undefined, money)).toBe('saldado ✓');
    expect(statusLabel({ owes: 50, owed: 0 }, money, false)).toBe('debe $50');
    expect(statusLabel({ owes: 0, owed: 50 }, money, false)).toBe('le deben $50');
  });
});

describe('montos por persona (GM-08)', () => {
  const list = [
    { ...ex('g', '2026-11-03', 900, ME, [ME, ANA, BEA]), id: '1' },
    { ...ex('g', '2026-11-10', 100, ANA, [ANA, BEA]), id: '2' },
    { ...ex('g', '2026-10-01', 50, BEA, [ME, BEA]), id: '3' },
  ];

  it('shareOf da la parte de la persona o null si no participa', () => {
    expect(shareOf(list[0], ANA)).toBe(300);
    expect(shareOf(list[1], ME)).toBeNull();
  });

  it('los totales de mes y año suman la parte de la persona', () => {
    const mine = list.filter((e) => shareOf(e, ME) !== null);
    const y = groupByYearMonth(mine, (e) => shareOf(e, ME) ?? 0);
    expect(y[0].total).toBe(325);
    expect(y[0].months.map((m) => [m.key, m.total, m.items.length])).toEqual([
      ['2026-11', 300, 1],
      ['2026-10', 25, 1],
    ]);
    expect(groupByYearMonth(list)[0].total).toBe(1050);
  });

  it('withMonths suma meses vacíos en orden, también de otro año', () => {
    const y = withMonths(groupByYearMonth(list), ['2026-12', '2026-10', '2025-03']);
    expect(y.map((g) => [g.year, g.months.map((m) => [m.key, m.items.length])])).toEqual([
      ['2026', [['2026-12', 0], ['2026-11', 2], ['2026-10', 1]]],
      ['2025', [['2025-03', 0]]],
    ]);
    expect(y[0].months[0].label).toBe('diciembre');
  });
});

describe('expenses.allWithShares', () => {
  beforeAll(() =>
    openFake(`
      CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
      INSERT INTO people (id, name, color) VALUES ('me', 'yo', '#B8C9B0');
      CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, emoji TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE group_members (group_id TEXT NOT NULL, person_id TEXT NOT NULL, PRIMARY KEY (group_id, person_id));
      CREATE TABLE expenses (
        id TEXT PRIMARY KEY, group_id TEXT NOT NULL, title TEXT NOT NULL, amount REAL NOT NULL,
        paid_by TEXT NOT NULL, date TEXT NOT NULL, split_kind TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE TABLE expense_shares (expense_id TEXT NOT NULL, person_id TEXT NOT NULL, amount REAL NOT NULL, PRIMARY KEY (expense_id, person_id));
    `),
  );

  it('trae todos los gastos con el grupo y la parte de cada uno', () => {
    const ana = people.add('Ana');
    const g = groups.create('viaje', '🏖', [ana.id]);
    const shares = [
      { person_id: ME, amount: 40 },
      { person_id: ana.id, amount: 60 },
    ];
    expenses.save({ group_id: g, title: 'nafta', amount: 100, paid_by: ME, date: '2026-11-01', split_kind: 'exact', shares });
    expenses.save({ group_id: g, title: 'peaje', amount: 10, paid_by: ana.id, date: '2026-11-02', split_kind: 'exact', shares: [{ person_id: ana.id, amount: 10 }] });
    const list = expenses.allWithShares();
    expect(list.map((e) => [e.title, e.group_name])).toEqual([
      ['peaje', 'viaje'],
      ['nafta', 'viaje'],
    ]);
    expect(list[1].shares).toEqual(expect.arrayContaining(shares));
    expect(list[0].shares).toEqual([{ person_id: ana.id, amount: 10 }]);
  });
});
