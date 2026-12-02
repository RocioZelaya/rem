import { openFake } from './sqlFake';
import { expenses, groups, ME, overview, people, settlements } from '@/db/girlmath';
import { monthStatus } from '@/features/girlmath/monthStatus';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

// Solo las tablas de girl math (copiadas de las migraciones de src/db/index.ts)
const SCHEMA = `
  CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
  INSERT INTO people (id, name, color) VALUES ('me', 'yo', '#B8C9B0');
  CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, emoji TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE group_members (group_id TEXT NOT NULL, person_id TEXT NOT NULL, PRIMARY KEY (group_id, person_id));
  CREATE TABLE expenses (
    id TEXT PRIMARY KEY, group_id TEXT NOT NULL, title TEXT NOT NULL, amount REAL NOT NULL,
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

beforeAll(() => openFake(SCHEMA));

describe('girl math: todo en pocas consultas (GEN-06)', () => {
  it('da lo mismo que pedir grupo por grupo', () => {
    const sofi = people.add('Sofi');
    const juli = people.add('Juli');
    people.add('Suelta'); // no está en ningún grupo
    const a = groups.create('depto', '🏠', [sofi.id]);
    const b = groups.create('viaje', '✈️', [sofi.id, juli.id]);
    expenses.save({ group_id: a, title: 'luz', amount: 100, paid_by: ME, date: '2026-10-02', split_kind: 'equal', shares: [{ person_id: ME, amount: 50 }, { person_id: sofi.id, amount: 50 }] });
    expenses.save({ group_id: b, title: 'nafta', amount: 90, paid_by: juli.id, date: '2026-10-05', split_kind: 'equal', shares: [ME, sofi.id, juli.id].map((person_id) => ({ person_id, amount: 30 })) });
    settlements.add({ group_id: a, from_id: sofi.id, to_id: ME, amount: 20, date: '2026-10-10' });

    const o = overview();
    expect(o.summaries).toEqual(groups.list().map((g) => groups.summary(g.id)));
    expect(o.expenses.filter((e) => !e.settlement)).toEqual(expenses.allWithShares());
    expect(o.settlements).toEqual(groups.list().flatMap((g) => groups.settlements(g.id)));
    expect(o.everyone.map((p) => p.name)).toEqual(['yo', 'Juli', 'Sofi']);
  });
});

describe('girl math: pagos de "saldar" en gastos (GM-04/06)', () => {
  it('aparecen en el mes del pago, suman su monto y no cambian el estado del mes', () => {
    const ana = people.add('Ana');
    const g = groups.create('cumple', '🎂', [ana.id]);
    expenses.save({ group_id: g, title: 'torta', amount: 100, paid_by: ana.id, date: '2026-11-02', split_kind: 'equal', shares: [{ person_id: ME, amount: 50 }, { person_id: ana.id, amount: 50 }] });
    // pago parcial: 30 de los 50
    settlements.add({ group_id: g, from_id: ME, to_id: ana.id, amount: 30, date: '2026-11-15' });

    const o = overview();
    const row = o.expenses.find((e) => e.settlement && e.group_id === g)!;
    expect(row).toMatchObject({ title: 'pago a Ana', amount: 30, date: '2026-11-15', paid_by: ME, group_name: 'cumple' });
    expect(row.shares).toEqual([{ person_id: ME, amount: 30 }]);
    // el estado del mes es el mismo con o sin las filas de pago: debo 20
    const real = o.expenses.filter((e) => !e.settlement);
    expect(monthStatus(o.expenses, o.settlements, ME)).toEqual(monthStatus(real, o.settlements, ME));
    expect(o.summaries.find((s) => s.group.id === g)!.mine).toBeCloseTo(-20);
  });
});
