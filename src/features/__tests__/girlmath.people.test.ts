import { openFake } from './sqlFake';
import { all } from '@/db';
import { chipPeople, expenses, groups, involvedIds, ME, overview, people, settlements, type Person } from '@/db/girlmath';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

// Solo las tablas de girl math (copiadas de las migraciones de src/db/index.ts)
const SCHEMA = `
  CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
  INSERT INTO people (id, name, color) VALUES ('me', 'yo', '#B8C9B0');
  CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, emoji TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE group_members (group_id TEXT NOT NULL, person_id TEXT NOT NULL, PRIMARY KEY (group_id, person_id));
  CREATE TABLE expenses (
    id TEXT PRIMARY KEY, group_id TEXT, title TEXT NOT NULL, amount REAL NOT NULL,
    paid_by TEXT NOT NULL, date TEXT NOT NULL, split_kind TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE expense_shares (expense_id TEXT NOT NULL, person_id TEXT NOT NULL, amount REAL NOT NULL, PRIMARY KEY (expense_id, person_id));
  CREATE TABLE settlements (
    id TEXT PRIMARY KEY, group_id TEXT NOT NULL, from_id TEXT NOT NULL, to_id TEXT NOT NULL, amount REAL NOT NULL, date TEXT NOT NULL
  );
  CREATE TABLE fixed_expenses (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, amount REAL NOT NULL,
    alias TEXT, pay_app TEXT, group_id TEXT, created_at INTEGER NOT NULL,
    freq TEXT NOT NULL DEFAULT 'monthly', variable INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE fixed_payments (
    fixed_id TEXT NOT NULL, period TEXT NOT NULL, paid_on TEXT NOT NULL, amount REAL NOT NULL, expense_id TEXT,
    PRIMARY KEY (fixed_id, period)
  );
`;

beforeEach(() => openFake(SCHEMA));

const split = (amounts: Record<string, number>) => Object.entries(amounts).map(([person_id, amount]) => ({ person_id, amount }));
const dump = () =>
  ['people', 'group_members', 'expenses', 'expense_shares', 'settlements'].map((tb) =>
    all<Record<string, unknown>>(`SELECT * FROM ${tb}`).map((r) => JSON.stringify(r)).sort(),
  );

describe('people.remove (GM-13)', () => {
  function setup() {
    const sofi = people.add('Sofi');
    const lula = people.add('Lula');
    const g = groups.create('depto', '🏠', [sofi.id, lula.id]);
    // pagué yo, partes de los tres: baja a lo que queda
    const luz = expenses.save({ group_id: g, title: 'luz', amount: 90, paid_by: ME, date: '2026-10-02', split_kind: 'equal', shares: split({ [ME]: 30, [sofi.id]: 30, [lula.id]: 30 }) });
    // pagué yo, solo la parte de Sofi: sin partes, se borra
    const regalo = expenses.save({ group_id: g, title: 'regalo', amount: 50, paid_by: ME, date: '2026-10-03', split_kind: 'exact', shares: split({ [sofi.id]: 50 }) });
    // pagó Sofi: se borra con sus partes
    const super_ = expenses.save({ group_id: g, title: 'super', amount: 60, paid_by: sofi.id, date: '2026-10-04', split_kind: 'equal', shares: split({ [ME]: 30, [lula.id]: 30 }) });
    // no la toca
    const nafta = expenses.save({ group_id: g, title: 'nafta', amount: 40, paid_by: lula.id, date: '2026-10-05', split_kind: 'equal', shares: split({ [ME]: 20, [lula.id]: 20 }) });
    settlements.add({ group_id: g, from_id: sofi.id, to_id: ME, amount: 10, date: '2026-10-10' });
    settlements.add({ group_id: g, from_id: ME, to_id: sofi.id, amount: 5, date: '2026-10-11' });
    settlements.add({ group_id: g, from_id: ME, to_id: lula.id, amount: 7, date: '2026-10-12' });
    return { sofi, lula, g, luz, regalo, super_, nafta };
  }

  it('cuenta su movimiento para la sheet', () => {
    const { sofi, lula } = setup();
    const u = people.usage();
    expect(u.map((p) => p.name)).toEqual(['Lula', 'Sofi']);
    expect(u.find((p) => p.id === sofi.id)).toMatchObject({ expenses: 3, paid: 1, payments: 2 });
    expect(u.find((p) => p.id === lula.id)).toMatchObject({ expenses: 3, paid: 1, payments: 1 });
  });

  it('borra sus partes (el gasto baja), los gastos sin partes, los que pagó, sus pagos y sus grupos', () => {
    const { sofi, lula, g, luz, regalo, super_, nafta } = setup();
    people.remove(sofi.id);
    expect(people.get(sofi.id)).toBeNull();
    expect(expenses.get(luz)).toMatchObject({ amount: 60 });
    expect(expenses.get(luz)!.shares.map((s) => s.person_id).sort()).toEqual([ME, lula.id].sort());
    expect(expenses.get(regalo)).toBeNull();
    expect(expenses.get(super_)).toBeNull();
    expect(all('SELECT * FROM expense_shares WHERE expense_id = ?', [super_])).toEqual([]);
    expect(expenses.get(nafta)).toMatchObject({ amount: 40 });
    expect(groups.settlements(g).map((s) => s.to_id)).toEqual([lula.id]);
    expect(groups.members(g).map((m) => m.id).sort()).toEqual([ME, lula.id].sort());
    expect(all('SELECT * FROM expense_shares WHERE person_id = ?', [sofi.id])).toEqual([]);
  });

  it('deshacer lo deja todo tal cual', () => {
    const { sofi } = setup();
    const before = dump();
    const undo = people.remove(sofi.id);
    expect(dump()).not.toEqual(before);
    undo();
    expect(dump()).toEqual(before);
  });

  it('"yo" nunca se borra', () => {
    setup();
    const before = dump();
    people.remove(ME);
    expect(dump()).toEqual(before);
  });
});

describe('groups.removeMember (GM-04)', () => {
  it('la saca del grupo, sus gastos quedan, y se puede deshacer', () => {
    const sofi = people.add('Sofi');
    const ana = people.add('Ana');
    const g = groups.create('viaje', '✈️', [sofi.id, ana.id]);
    expenses.save({ group_id: g, title: 'nafta', amount: 40, paid_by: sofi.id, date: '2026-10-05', split_kind: 'equal', shares: split({ [ME]: 20, [sofi.id]: 20 }) });
    settlements.add({ group_id: g, from_id: ME, to_id: sofi.id, amount: 20, date: '2026-10-06' });
    expect(groups.memberUsage(g, sofi.id)).toBe(2);
    expect(groups.memberUsage(g, ana.id)).toBe(0);
    const undo = groups.removeMember(g, sofi.id);
    expect(groups.members(g).map((m) => m.id).sort()).toEqual([ME, ana.id].sort());
    expect(groups.expenses(g)).toHaveLength(1);
    undo();
    expect(groups.members(g).map((m) => m.id)).toContain(sofi.id);
    groups.removeMember(g, ME);
    expect(groups.members(g).map((m) => m.id)).toContain(ME);
  });
});

describe('chips de filtro (GM-08)', () => {
  const p = (id: string): Person => ({ id, name: id, color: '#000' });

  it('"yo" siempre; el resto solo con movimiento y sin ocultar', () => {
    const involved = involvedIds(
      [{ paid_by: 'ana', shares: [{ person_id: ME }, { person_id: 'bea' }] }],
      [{ from_id: 'cata', to_id: ME }],
    );
    const list = [p(ME), p('ana'), p('bea'), p('cata'), p('dani')];
    expect(chipPeople(list, involved, []).map((x) => x.id)).toEqual([ME, 'ana', 'bea', 'cata']);
    expect(chipPeople(list, involved, ['bea', ME]).map((x) => x.id)).toEqual([ME, 'ana', 'cata']);
  });

  it('overview: una persona sin movimiento no tiene chip, pero hay fila para abrir "personas"', () => {
    const sofi = people.add('Sofi');
    const lula = people.add('Lula');
    const g = groups.create('depto', '🏠', [sofi.id, lula.id]);
    expect(overview().chips.map((x) => x.id)).toEqual([ME]);
    expect(overview().hasPeople).toBe(true);
    expenses.save({ group_id: g, title: 'luz', amount: 20, paid_by: ME, date: '2026-10-02', split_kind: 'equal', shares: split({ [ME]: 10, [sofi.id]: 10 }) });
    expect(overview().chips.map((x) => x.id)).toEqual([ME, sofi.id]);
  });
});
