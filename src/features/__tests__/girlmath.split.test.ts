import initSqlJs from 'sql.js';
import { openFake } from './sqlFake';
import { fixed } from '@/db/fixed';
import { expenses, groups, ME, people } from '@/db/girlmath';
import { fixedShares } from '@/features/fixed/split';
import { splitFromShares } from '@/features/girlmath/SplitEditor';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

const { MIGRATIONS } = jest.requireActual<typeof import('@/db')>('@/db');

// el esquema real: todas las migraciones, incluida la 15
beforeAll(() => openFake(MIGRATIONS.join('\n')));

const base = { alias: null, pay_app: 'otro', variable: false, freq: 'monthly' as const };
const sharesOf = (expenseId: string | null) =>
  Object.fromEntries((expenseId ? expenses.get(expenseId)!.shares : []).map((s) => [s.person_id, s.amount]));

describe('migración 15 (GM-15)', () => {
  it('suma split_kind (iguales por defecto) y split a los fijos que ya estaban', async () => {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    MIGRATIONS.slice(0, 14).forEach((m) => db.exec(m));
    db.exec(`INSERT INTO fixed_expenses (id, name, amount, alias, pay_app, group_id, created_at) VALUES ('f', 'luz', 100, NULL, 'otro', 'g', 1)`);
    db.exec(MIGRATIONS[14]);
    expect(db.exec('SELECT split_kind, split FROM fixed_expenses')[0].values).toEqual([['equal', null]]);
  });
});

describe('fixedShares: la división de un fijo al pagarlo (GM-15)', () => {
  const members = [ME, 'a', 'b'];
  it('sin división (fijos de antes): iguales entre todos', () => {
    expect(fixedShares('equal', null, members, 90)).toEqual([
      { person_id: ME, amount: 30 },
      { person_id: 'a', amount: 30 },
      { person_id: 'b', amount: 30 },
    ]);
  });
  it('iguales entre los elegidos, ignorando a quien ya no está en el grupo', () => {
    expect(fixedShares('equal', { [ME]: 1, a: 1, gone: 1 }, members, 100)).toEqual([
      { person_id: ME, amount: 50 },
      { person_id: 'a', amount: 50 },
    ]);
  });
  it('porcentajes', () => {
    expect(fixedShares('percent', { [ME]: 70, a: 30 }, members, 1000)).toEqual([
      { person_id: ME, amount: 700 },
      { person_id: 'a', amount: 300 },
    ]);
  });
  it('montos: tal cual, o en proporción si se pagó otro total', () => {
    expect(fixedShares('exact', { [ME]: 600, b: 400 }, members, 1000)).toEqual([
      { person_id: ME, amount: 600 },
      { person_id: 'b', amount: 400 },
    ]);
    expect(fixedShares('exact', { [ME]: 600, b: 400 }, members, 1500)).toEqual([
      { person_id: ME, amount: 900 },
      { person_id: 'b', amount: 600 },
    ]);
  });
  it('si nadie de la división sigue en el grupo, iguales entre los miembros', () => {
    expect(fixedShares('percent', { gone: 100 }, [ME, 'a'], 10)).toEqual([
      { person_id: ME, amount: 5 },
      { person_id: 'a', amount: 5 },
    ]);
  });
});

describe('fijo con grupo y división (GM-15)', () => {
  it('al pagarlo, el gasto del grupo usa la división guardada', () => {
    const ana = people.add('Ana');
    const bea = people.add('Bea');
    const g = groups.create('depto', '🏠', [ana.id, bea.id]);
    const id = fixed.save({ ...base, name: 'alquiler', amount: 1000, group_id: g, split_kind: 'exact', split: { [ME]: 500, [ana.id]: 500 } });
    expect(fixed.get(id)).toMatchObject({ split_kind: 'exact', split: { [ME]: 500, [ana.id]: 500 } });
    fixed.markPaid(id, '2026-11', '2026-11-03');
    const e = fixed.paymentOf(id, '2026-11')!.expense_id;
    expect(sharesOf(e)).toEqual({ [ME]: 500, [ana.id]: 500 });
    expect(expenses.get(e!)).toMatchObject({ paid_by: ME, split_kind: 'exact' });
  });

  it('un variable se divide por %; si viene "montos" se guarda en iguales', () => {
    const ana = people.add('Ana2');
    const g = groups.create('luz', '💡', [ana.id]);
    const id = fixed.save({ ...base, variable: true, name: 'luz', amount: 0, group_id: g, split_kind: 'percent', split: { [ME]: 25, [ana.id]: 75 } });
    fixed.markPaid(id, '2026-11', '2026-11-03', 2000);
    expect(sharesOf(fixed.paymentOf(id, '2026-11')!.expense_id)).toEqual({ [ME]: 500, [ana.id]: 1500 });
    fixed.save({ ...fixed.get(id)!, split_kind: 'exact' });
    expect(fixed.get(id)!.split_kind).toBe('equal');
  });

  it('sin grupo no guarda división', () => {
    const id = fixed.save({ ...base, name: 'gym', amount: 10, group_id: null, split_kind: 'percent', split: { [ME]: 100 } });
    expect(fixed.get(id)).toMatchObject({ split_kind: 'equal', split: null });
  });
});

describe('cambiar el grupo de un gasto (GM-14)', () => {
  it('de un grupo a personal y a otro grupo', () => {
    const ana = people.add('Caro');
    const g1 = groups.create('viaje', '✈️', [ana.id]);
    const g2 = groups.create('casa', '🏠', [ana.id]);
    const id = expenses.save({ group_id: g1, title: 'nafta', amount: 100, paid_by: ana.id, date: '2026-11-20', split_kind: 'equal', shares: [{ person_id: ME, amount: 50 }, { person_id: ana.id, amount: 50 }] });
    expenses.savePersonal({ id, title: 'nafta', amount: 100, date: '2026-11-20' });
    expect(expenses.get(id)).toMatchObject({ group_id: null, paid_by: ME, shares: [{ person_id: ME, amount: 100 }] });
    expect(groups.summary(g1)!.mine).toBe(0);
    expenses.save({ id, group_id: g2, title: 'nafta', amount: 100, paid_by: ME, date: '2026-11-20', split_kind: 'percent', shares: [{ person_id: ME, amount: 40 }, { person_id: ana.id, amount: 60 }] });
    expect(groups.expenses(g2).map((e) => e.id)).toEqual([id]);
    expect(groups.summary(g2)!.mine).toBe(60);
  });

  it('reabrir un gasto por % vuelve a mostrar los %', () => {
    expect(splitFromShares('percent', 300, [{ person_id: ME, amount: 100 }, { person_id: 'a', amount: 200 }])).toEqual({
      kind: 'percent',
      values: { [ME]: 33.33, a: 66.67 },
    });
  });
});
