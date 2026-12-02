import initSqlJs from 'sql.js';
import { openFake } from './sqlFake';
import { fixed } from '@/db/fixed';
import { expenses, groups, ME, overview, people } from '@/db/girlmath';
import { monthStatus } from '@/features/girlmath/monthStatus';
import { currentPeriod, fixedTotals, lastPayment, periodLabel, statusLabel } from '@/features/fixed/period';
import { PAY_APPS } from '@/features/fixed/payApps';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

// Solo las tablas que tocan estos tests (como quedan después de las migraciones de src/db/index.ts)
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
    freq TEXT NOT NULL DEFAULT 'monthly', variable INTEGER NOT NULL DEFAULT 0,
    split_kind TEXT NOT NULL DEFAULT 'equal', split TEXT
  );
  CREATE TABLE fixed_payments (
    fixed_id TEXT NOT NULL, period TEXT NOT NULL, paid_on TEXT NOT NULL, amount REAL NOT NULL, expense_id TEXT,
    PRIMARY KEY (fixed_id, period)
  );
`;

beforeAll(() => openFake(SCHEMA));

const base = { alias: null, pay_app: 'otro', group_id: null, variable: false, freq: 'monthly' as const };

describe('fijos: períodos', () => {
  it('mensual: este mes, con la clave de siempre (YYYY-MM)', () => {
    const p = currentPeriod('monthly', '2026-09-20', '2026-11-03');
    expect(p).toEqual({ freq: 'monthly', key: '2026-11', start: '2026-11-01', next: '2026-12-01' });
    expect(periodLabel(p)).toBe('este mes');
    expect(statusLabel(p, null)).toBe('este mes · sin pagar');
    expect(statusLabel(p, '2026-11-03')).toBe('pagado el 3 de nov · próximo en diciembre');
  });

  it('cada 2 meses: bloques anclados al mes de creación, cruzando el año', () => {
    expect(currentPeriod('bimonthly', '2026-11-25', '2026-12-31').key).toBe('2026-11');
    const p = currentPeriod('bimonthly', '2026-11-25', '2027-01-02');
    expect(p).toEqual({ freq: 'bimonthly', key: '2027-01', start: '2027-01-01', next: '2027-03-01' });
    expect(periodLabel(p)).toBe('ene–feb');
    expect(periodLabel(currentPeriod('bimonthly', '2026-11-01', '2026-11-03'))).toBe('nov–dic');
    expect(statusLabel(currentPeriod('bimonthly', '2026-11-01', '2026-11-03'), '2026-11-03')).toBe('pagado el 3 de nov · próximo en enero');
  });

  it('cada 3 y 6 meses, y anual: 12 meses desde el de creación', () => {
    expect(periodLabel(currentPeriod('quarterly', '2026-11-10', '2027-02-10'))).toBe('feb–abr');
    expect(periodLabel(currentPeriod('semiannual', '2026-03-10', '2026-11-03'))).toBe('sep–feb');
    const y = currentPeriod('yearly', '2026-03-10', '2027-02-28');
    expect(y.key).toBe('2026-03');
    expect(periodLabel(y)).toBe('mar–feb');
    expect(statusLabel(y, '2026-03-11')).toBe('pagado el 11 de mar · próximo en marzo de 2027');
    expect(currentPeriod('yearly', '2026-03-10', '2027-03-01').key).toBe('2027-03');
  });

  it('semanal: de lunes a domingo', () => {
    // 2026-11-03 es martes; 2026-11-08 domingo; 2026-11-09 lunes
    const p = currentPeriod('weekly', '2026-10-01', '2026-11-03');
    expect(p).toEqual({ freq: 'weekly', key: '2026-11-02', start: '2026-11-02', next: '2026-11-09' });
    expect(currentPeriod('weekly', '2026-10-01', '2026-11-08').key).toBe('2026-11-02');
    expect(currentPeriod('weekly', '2026-10-01', '2026-11-09').key).toBe('2026-11-09');
    expect(currentPeriod('weekly', '2026-10-01', '2027-01-01').key).toBe('2026-12-28');
    expect(statusLabel(p, null)).toBe('esta semana · sin pagar');
    expect(statusLabel(p, '2026-11-03')).toBe('pagado el 3 de nov · próximo el lunes 9');
  });

  it('último pago y totales: los variables sin pagar cuentan con el último monto', () => {
    expect(lastPayment([])).toBeNull();
    expect(
      lastPayment([
        { period: '2026-09', paid_on: '2026-09-05', amount: 1 },
        { period: '2026-10', paid_on: '2026-10-07', amount: 2 },
        { period: '2026-08', paid_on: '2026-08-01', amount: 3 },
      ])?.amount,
    ).toBe(2);
    expect(
      fixedTotals([
        { amount: 100, variable: false, paid: null, last: 90 },
        { amount: 200, variable: false, paid: 200, last: 200 },
        { amount: 0, variable: true, paid: null, last: 50 },
        { amount: 0, variable: true, paid: 70, last: 70 },
        { amount: 0, variable: true, paid: null, last: null },
      ]),
    ).toEqual({ paid: 270, total: 420 });
  });

  it('las apps tienen paquete (menos "otro")', () => {
    expect(PAY_APPS.filter((a) => !a.pkg).map((a) => a.key)).toEqual(['otro']);
    expect(new Set(PAY_APPS.map((a) => a.key)).size).toBe(PAY_APPS.length);
  });
});

describe('fijos: pagado y deshacer', () => {
  it('pagar sin grupo marca el período y deshacer lo vuelve a pendiente', () => {
    const id = fixed.save({ ...base, name: 'luz', amount: 18000 });
    const undo = fixed.markPaid(id, '2026-11', '2026-11-03');
    expect(fixed.paymentOf(id, '2026-11')).toMatchObject({ paid_on: '2026-11-03', amount: 18000, expense_id: null });
    expect(fixed.paymentOf(id, '2026-12')).toBeNull();
    // dos veces el mismo período no duplica
    fixed.markPaid(id, '2026-11', '2026-11-04');
    expect(fixed.paymentOf(id, '2026-11')?.paid_on).toBe('2026-11-03');
    undo();
    expect(fixed.paymentOf(id, '2026-11')).toBeNull();
  });

  it('con grupo anota un gasto pagado por mí en partes iguales, y deshacer lo saca', () => {
    const sofi = people.add('Sofi');
    const g = groups.create('depto', '🏠', [sofi.id]);
    const id = fixed.save({ ...base, name: 'alquiler', amount: 350000.01, alias: 'depto.casa.mp', pay_app: 'mercadopago', group_id: g });
    const undo = fixed.markPaid(id, '2026-11', '2026-11-03');
    const p = fixed.paymentOf(id, '2026-11')!;
    const e = expenses.get(p.expense_id!)!;
    expect(e).toMatchObject({ group_id: g, title: 'alquiler', amount: 350000.01, paid_by: ME, date: '2026-11-03', split_kind: 'equal' });
    expect(e.shares.map((s) => s.amount).sort()).toEqual([175000, 175000.01]);
    expect(groups.summary(g)!.mine).toBeCloseTo(175000, 1);

    undo();
    expect(fixed.paymentOf(id, '2026-11')).toBeNull();
    expect(expenses.get(p.expense_id!)).toBeNull();
    expect(groups.summary(g)!.mine).toBe(0);
  });

  it('variable: se guarda sin monto, se paga con el monto pedido y el grupo usa ese', () => {
    const g = groups.list()[0].id;
    const id = fixed.save({ ...base, name: 'gas', amount: 999, variable: true, freq: 'bimonthly', group_id: g });
    expect(fixed.get(id)).toMatchObject({ amount: 0, variable: true, freq: 'bimonthly' });
    expect(fixed.lastAmount(id)).toBeNull();
    fixed.markPaid(id, '2026-09', '2026-09-10', 8000);
    fixed.markPaid(id, '2026-11', '2026-11-03', 12000.5);
    expect(fixed.lastAmount(id)).toBe(12000.5);
    const p = fixed.paymentOf(id, '2026-11')!;
    expect(expenses.get(p.expense_id!)).toMatchObject({ amount: 12000.5 });
    fixed.unpay(id, '2026-11');
    expect(fixed.lastAmount(id)).toBe(8000);
    fixed.unpay(id, '2026-09');
  });

  it('desmarcar un pago se deshace con su gasto', () => {
    const g = groups.list()[0].id;
    const id = fixed.list().find((f) => f.name === 'alquiler')!.id;
    fixed.markPaid(id, '2026-12', '2026-12-01');
    const expenseId = fixed.paymentOf(id, '2026-12')!.expense_id!;
    const undo = fixed.unpay(id, '2026-12');
    expect(fixed.paymentOf(id, '2026-12')).toBeNull();
    expect(expenses.get(expenseId)).toBeNull();
    undo();
    expect(fixed.paymentOf(id, '2026-12')?.paid_on).toBe('2026-12-01');
    expect(expenses.get(expenseId)?.shares).toHaveLength(2);
    expect(groups.summary(g)!.mine).toBeGreaterThan(0);
  });

  it('borrar un fijo se deshace con su historial; el gasto del grupo queda', () => {
    const f = fixed.list().find((x) => x.name === 'alquiler')!;
    const expenseId = fixed.paymentOf(f.id, '2026-12')!.expense_id!;
    const undo = fixed.remove(f.id);
    expect(fixed.get(f.id)).toBeNull();
    expect(fixed.paymentOf(f.id, '2026-12')).toBeNull();
    expect(expenses.get(expenseId)).not.toBeNull();
    undo();
    expect(fixed.get(f.id)).toEqual(f);
    expect(fixed.paymentOf(f.id, '2026-12')).not.toBeNull();
  });

  it('editar cambia los datos sin tocar los pagos', () => {
    const f = fixed.list().find((x) => x.name === 'luz')!;
    fixed.markPaid(f.id, '2026-10', '2026-10-15');
    fixed.save({ ...f, amount: 21000 });
    expect(fixed.get(f.id)).toMatchObject({ amount: 21000, freq: f.freq, created_at: f.created_at });
    expect(fixed.paymentOf(f.id, '2026-10')?.amount).toBe(18000);
  });
});

describe('fijos: migración 9', () => {
  it('un fijo de v8 queda mensual, sin día de vencimiento, con sus pagos y el id del gasto de grupo', async () => {
    const { MIGRATIONS } = jest.requireActual<typeof import('@/db')>('@/db');
    expect(MIGRATIONS.length).toBeGreaterThanOrEqual(9);
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    MIGRATIONS.slice(0, 8).forEach((m) => db.exec(m));
    db.exec(`
      INSERT INTO fixed_expenses (id, name, amount, due_day, alias, pay_app, group_id, created_at)
        VALUES ('f1', 'alquiler', 350000, 31, 'depto.casa.mp', 'mercadopago', 'g1', 1790000000000);
      INSERT INTO fixed_payments (fixed_id, month, paid_on, amount, expense_id) VALUES ('f1', '2026-10', '2026-10-05', 350000, 'e1');
      INSERT INTO fixed_payments (fixed_id, month, paid_on, amount, expense_id) VALUES ('f1', '2026-11', '2026-11-02', 350000, NULL);
    `);
    db.exec(MIGRATIONS[8]);
    const rows = (sql: string) => {
      const [r] = db.exec(sql);
      return r.values.map((v) => Object.fromEntries(r.columns.map((c, i) => [c, v[i]])));
    };
    const [f] = rows('SELECT * FROM fixed_expenses');
    expect(f).toEqual({
      id: 'f1', name: 'alquiler', amount: 350000, alias: 'depto.casa.mp', pay_app: 'mercadopago', group_id: 'g1',
      created_at: 1790000000000, freq: 'monthly', variable: 0,
    });
    expect(rows('SELECT * FROM fixed_payments ORDER BY period')).toEqual([
      { fixed_id: 'f1', period: '2026-10', paid_on: '2026-10-05', amount: 350000, expense_id: 'e1' },
      { fixed_id: 'f1', period: '2026-11', paid_on: '2026-11-02', amount: 350000, expense_id: null },
    ]);
    // el pago de este mes es el del período actual de un mensual
    expect(currentPeriod('monthly', '2026-09-20', '2026-11-03').key).toBe('2026-11');
    // sigue siendo un pago por período: no se puede repetir
    expect(() => db.exec(`INSERT INTO fixed_payments (fixed_id, period, paid_on, amount) VALUES ('f1', '2026-11', 'x', 1)`)).toThrow();
  });
});

describe('fijos: cambiar la frecuencia', () => {
  it('el último pago pasa a la clave del período nuevo en el que cae', () => {
    const id = fixed.save({ ...base, name: 'alquiler', amount: 1000 });
    fixed.markPaid(id, '2026-11', '2026-11-03', 1000);
    const f = fixed.get(id)!;
    fixed.save({ ...base, id, name: f.name, amount: 1000, freq: 'weekly' });
    // 3/11/2026 es martes: su semana arranca el lunes 2
    expect(fixed.paymentOf(id, '2026-11-02')?.paid_on).toBe('2026-11-03');
    expect(fixed.paymentOf(id, '2026-11')).toBeNull();
  });
});

describe('fijos en "gastos" (GM-06/09)', () => {
  it('un fijo sin grupo pagado aparece en gastos con la fecha del pago, sin cambiar lo que se debe', () => {
    const id = fixed.save({ ...base, name: 'gimnasio', amount: 30000 });
    const undo = fixed.markPaid(id, '2026-11', '2026-11-12');
    const row = overview().expenses.find((e) => e.fixed_id === id);
    expect(row).toMatchObject({ title: 'gimnasio', amount: 30000, date: '2026-11-12', paid_by: ME, group_name: '' });
    expect(row!.shares).toEqual([{ person_id: ME, amount: 30000 }]);
    // no suma nada a "debés" / "te deben" del mes
    expect(monthStatus(overview().expenses, [], ME)['2026-11']).toBeUndefined();
    undo();
    expect(overview().expenses.some((e) => e.fixed_id === id)).toBe(false);
  });

  it('un fijo con grupo no se duplica: queda solo el gasto del grupo', () => {
    const sofi = people.add('Sofi2');
    const g = groups.create('depto2', '🏠', [sofi.id]);
    const id = fixed.save({ ...base, name: 'expensas', amount: 1000, group_id: g });
    fixed.markPaid(id, '2026-11', '2026-11-12');
    const list = overview().expenses.filter((e) => e.title === 'expensas');
    expect(list).toHaveLength(1);
    expect(list[0].group_id).toBe(g);
    expect(list[0].fixed_id).toBeUndefined();
  });
});
