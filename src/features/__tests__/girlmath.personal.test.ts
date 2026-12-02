import initSqlJs from 'sql.js';
import { all, openFake } from './sqlFake';
import { expenses, groups, ME, overview, people, settlements } from '@/db/girlmath';
import { groupByYearMonth } from '@/features/girlmath/byPeriod';
import { monthStatus, shareOf } from '@/features/girlmath/monthStatus';
import { addOnce } from '@/features/girlmath/PersonPicker';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

const { MIGRATIONS } = jest.requireActual<typeof import('@/db')>('@/db');

// el esquema real: todas las migraciones, incluida la 14
beforeAll(() => openFake(MIGRATIONS.join('\n')));

describe('migración 14 (GM-12)', () => {
  it('deja expenses.group_id sin NOT NULL y conserva los gastos y sus partes', async () => {
    expect(MIGRATIONS.length).toBeGreaterThanOrEqual(14);
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    MIGRATIONS.slice(0, 13).forEach((m) => db.exec(m));
    db.exec(`INSERT INTO groups (id, name, emoji, created_at) VALUES ('g', 'depto', '🏠', 1)`);
    db.exec(`INSERT INTO expenses VALUES ('e1', 'g', 'luz', 100, 'me', '2026-11-02', 'equal', 5)`);
    db.exec(`INSERT INTO expense_shares VALUES ('e1', 'me', 50), ('e1', 'p', 50)`);
    expect(() => db.exec(`INSERT INTO expenses VALUES ('x', NULL, 'café', 1, 'me', '2026-11-02', 'exact', 1)`)).toThrow();
    db.exec(MIGRATIONS[13]);
    const [r] = db.exec('SELECT * FROM expenses');
    expect(r.columns).toEqual(['id', 'group_id', 'title', 'amount', 'paid_by', 'date', 'split_kind', 'created_at']);
    expect(r.values).toEqual([['e1', 'g', 'luz', 100, 'me', '2026-11-02', 'equal', 5]]);
    expect(db.exec('SELECT COUNT(*) FROM expense_shares')[0].values[0][0]).toBe(2);
    db.exec(`INSERT INTO expenses VALUES ('x', NULL, 'café', 1, 'me', '2026-11-02', 'exact', 1)`);
    const notNull = db.exec(`SELECT "notnull" FROM pragma_table_info('expenses') WHERE name = 'group_id'`)[0].values[0][0];
    expect(notNull).toBe(0);
  });
});

describe('persona duplicada (GM-04)', () => {
  it('"listo" y perder el foco suman a la persona una sola vez', () => {
    const before = people.list().length;
    const done = { current: false };
    const selected: string[] = [];
    const onToggle = jest.fn((id: string) => selected.push(id));
    const finish = jest.fn();
    // onSubmitEditing y después onBlur, con el mismo nombre del closure
    addOnce(done, 'Lula', selected, onToggle, finish);
    addOnce(done, 'Lula', selected, onToggle, finish);
    expect(people.list().length).toBe(before + 1);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it('un nombre que ya existe se reusa (y si ya estaba elegida no se saca)', () => {
    const lula = people.list().find((p) => p.name === 'Lula')!;
    const before = people.list().length;
    const onToggle = jest.fn();
    addOnce({ current: false }, '  lula ', [], onToggle, () => {});
    expect(onToggle).toHaveBeenCalledWith(lula.id);
    addOnce({ current: false }, 'Lula', [lula.id], onToggle, () => {});
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(people.list().length).toBe(before);
    expect(people.findOrAdd('LULA').id).toBe(lula.id);
  });

  it('vacío no suma a nadie', () => {
    const before = people.list().length;
    const onToggle = jest.fn();
    addOnce({ current: false }, '   ', [], onToggle, () => {});
    expect(onToggle).not.toHaveBeenCalled();
    expect(people.list().length).toBe(before);
  });
});

describe('gastos personales (GM-12)', () => {
  it('se guardan sin grupo, pagados por mí y con toda la parte mía', () => {
    const id = expenses.savePersonal({ title: 'café', amount: 2500, date: '2026-11-03' });
    expect(expenses.get(id)).toEqual({
      id, group_id: null, title: 'café', amount: 2500, paid_by: ME, date: '2026-11-03', split_kind: 'exact', created_at: expect.any(Number),
      shares: [{ person_id: ME, amount: 2500 }],
    });
    // editar lo deja personal
    expenses.savePersonal({ id, title: 'café y medialuna', amount: 3000, date: '2026-11-03' });
    expect(expenses.get(id)).toMatchObject({ group_id: null, amount: 3000, shares: [{ person_id: ME, amount: 3000 }] });
  });

  it('aparecen en "gastos", suman al total y a "yo", no desde otra persona ni cambian el estado del mes', () => {
    const ana = people.add('Ana');
    const g = groups.create('cumple', '🎂', [ana.id]);
    expenses.save({ group_id: g, title: 'torta', amount: 100, paid_by: ana.id, date: '2026-11-02', split_kind: 'equal', shares: [{ person_id: ME, amount: 50 }, { person_id: ana.id, amount: 50 }] });
    const before = overview();
    const statusBefore = monthStatus(before.expenses, before.settlements, ME);
    const anaBefore = monthStatus(before.expenses, before.settlements, ana.id);

    const id = expenses.savePersonal({ title: 'remera', amount: 7000, date: '2026-11-20' });
    const o = overview();
    const row = o.expenses.find((e) => e.id === id)!;
    expect(row).toMatchObject({ group_id: null, group_name: '', amount: 7000 });

    // estado del mes y deudas: igual que sin el gasto personal
    expect(monthStatus(o.expenses, o.settlements, ME)).toEqual(statusBefore);
    expect(monthStatus(o.expenses, o.settlements, ana.id)).toEqual(anaBefore);
    expect(o.summaries).toEqual(before.summaries);

    // total: suma entero; "yo": suma mi parte (el monto entero); Ana: no aparece
    const nov = (list: typeof o.expenses, amountOf: (e: (typeof o.expenses)[number]) => number) =>
      groupByYearMonth(list, amountOf)[0].months.find((m) => m.key === '2026-11')!;
    const prevTotal = nov(before.expenses, (e) => e.amount).total;
    const prevMine = nov(before.expenses, (e) => shareOf(e, ME) ?? 0).total;
    expect(nov(o.expenses, (e) => e.amount).total).toBe(prevTotal + 7000);
    expect(nov(o.expenses, (e) => shareOf(e, ME) ?? 0).total).toBe(prevMine + 7000);
    const fromAna = o.expenses.filter((e) => shareOf(e, ana.id) !== null || e.paid_by === ana.id || e.settlement?.to === ana.id);
    expect(fromAna.some((e) => e.id === id)).toBe(false);
  });

  it('borrar uno se puede deshacer, y borrar un grupo no se lleva los personales', () => {
    const id = expenses.savePersonal({ title: 'libro', amount: 15000, date: '2026-10-01' });
    const undo = expenses.remove(id);
    expect(expenses.get(id)).toBeNull();
    undo();
    expect(expenses.get(id)).toMatchObject({ group_id: null, shares: [{ person_id: ME, amount: 15000 }] });

    const bea = people.add('Bea');
    const g = groups.create('borrable', '🎉', [bea.id]);
    expenses.save({ group_id: g, title: 'globos', amount: 10, paid_by: ME, date: '2026-10-01', split_kind: 'exact', shares: [{ person_id: bea.id, amount: 10 }] });
    groups.remove(g);
    expect(expenses.get(id)).not.toBeNull();
    // un gasto que quedó de un grupo que ya no está no aparece (el LEFT JOIN solo suma los sin grupo)
    expenses.save({ group_id: 'no-existe', title: 'huérfano', amount: 1, paid_by: ME, date: '2026-10-01', split_kind: 'exact', shares: [] });
    expect(all<{ n: number }>("SELECT COUNT(*) AS n FROM expenses WHERE group_id = 'no-existe'")[0].n).toBe(1);
    expect(expenses.all().map((e) => e.title)).not.toContain('huérfano');
    expect(expenses.all().map((e) => e.title)).toContain('libro');
  });

  it('con pagos de "saldar" en el mismo mes, los personales siguen sin cambiar el estado', () => {
    const g = groups.list().find((x) => x.name === 'cumple')!;
    settlements.add({ group_id: g.id, from_id: ME, to_id: people.list().find((p) => p.name === 'Ana')!.id, amount: 30, date: '2026-11-21' });
    const o = overview();
    const sinPersonales = o.expenses.filter((e) => e.group_id !== null || e.fixed_id);
    expect(monthStatus(o.expenses, o.settlements, ME)).toEqual(monthStatus(sinPersonales, o.settlements, ME));
    expect(monthStatus(o.expenses, o.settlements, ME)['2026-11']).toEqual({ owes: 20, owed: 0 });
  });
});
