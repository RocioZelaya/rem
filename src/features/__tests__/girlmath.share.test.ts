import { balancesOf, simplify } from '../girlmath/balances';
import { canGoNext, inRange, monthOf, shiftMonth } from '../girlmath/groupFilter';
import { MAX_LINES, shareDetail } from '../girlmath/shareDetail';

const ex = (title: string, date: string, paid_by: string, shares: Record<string, number>) => ({
  title,
  date,
  paid_by,
  amount: Object.values(shares).reduce((a, b) => a + b, 0),
  shares: Object.entries(shares).map(([person_id, amount]) => ({ person_id, amount })),
});
const pay = (from_id: string, to_id: string, amount: number, date: string) => ({ from_id, to_id, amount, date });

describe('shareDetail (GM-17)', () => {
  it('cada persona con lo que me debe y de dónde sale, sin cuentas cruzadas', () => {
    const list = [
      ex('pizza', '2026-11-10', 'me', { me: 3000, ana: 3000 }),
      ex('nafta', '2026-11-12', 'ana', { me: 1000, ana: 1000 }),
      ex('súper', '2026-11-01', 'me', { me: 500, bea: 500 }),
    ];
    const pays = [pay('ana', 'me', 500, '2026-11-20'), pay('me', 'bea', 100, '2026-11-02')];
    const transfers = simplify(balancesOf(list, pays));
    const d = shareDetail(transfers, list, pays);
    expect(d.entries.map((e) => [e.person, e.amount, e.crossed])).toEqual([
      ['ana', 1500, 0],
      ['bea', 600, 0],
    ]);
    expect(d.total).toBe(2100);
    expect(d.entries[0].lines).toEqual([
      { kind: 'payment', date: '2026-11-20', toMe: true, amount: -500 },
      { kind: 'expense', date: '2026-11-12', title: 'nafta', amount: -1000 },
      { kind: 'expense', date: '2026-11-10', title: 'pizza', amount: 3000 },
    ]);
    expect(d.entries[1].lines).toEqual([
      { kind: 'payment', date: '2026-11-02', toMe: false, amount: 100 },
      { kind: 'expense', date: '2026-11-01', title: 'súper', amount: 500 },
    ]);
  });

  it('si lo simplificado no da igual que lo de a dos, la diferencia va como cuentas cruzadas', () => {
    // bea le debe 100 a ana y ana me debe 100: simplificado, bea me paga a mí
    const list = [ex('cena', '2026-11-05', 'me', { me: 100, ana: 100 }), ex('taxi', '2026-11-06', 'ana', { ana: 100, bea: 100 })];
    const d = shareDetail(simplify(balancesOf(list)), list, []);
    expect(d.entries).toHaveLength(1);
    expect(d.entries[0]).toMatchObject({ person: 'bea', amount: 100, lines: [], crossed: 100 });
  });

  it('si nadie me debe no hay entradas', () => {
    const list = [ex('cena', '2026-11-05', 'ana', { me: 100, ana: 100 })];
    expect(shareDetail(simplify(balancesOf(list)), list, [])).toEqual({ entries: [], total: 0 });
  });

  it('corta en MAX_LINES y cuenta las que quedan', () => {
    const list = Array.from({ length: MAX_LINES + 3 }, (_, i) => ex(`g${i}`, `2026-11-${String(i + 1).padStart(2, '0')}`, 'me', { me: 10, ana: 10 }));
    const e = shareDetail(simplify(balancesOf(list)), list, []).entries[0];
    expect(e.lines).toHaveLength(MAX_LINES);
    expect(e.more).toBe(3);
    expect(e.lines[0]).toMatchObject({ title: `g${MAX_LINES + 2}` });
    expect(e.amount).toBe(110);
  });
});

describe('groupFilter (GM-16)', () => {
  const today = '2026-11-29';
  it('arranca en el mes actual y no pasa de ahí', () => {
    const r = monthOf(today);
    expect(r).toEqual({ from: '2026-11-01', to: '2026-11-30', month: true });
    expect(canGoNext(r, today)).toBe(false);
    expect(shiftMonth(r, 1, today)).toBeNull();
  });
  it('cruza el año para atrás y para adelante', () => {
    const jan = shiftMonth(shiftMonth(monthOf('2026-02-10'), -1, today)!, -1, today)!;
    expect(jan).toEqual({ from: '2025-12-01', to: '2025-12-31', month: true });
    expect(shiftMonth(jan, 1, today)).toEqual({ from: '2026-01-01', to: '2026-01-31', month: true });
    expect(canGoNext(jan, today)).toBe(true);
  });
  it('un rango no tiene flechas y filtra con los extremos incluidos', () => {
    expect(canGoNext({ from: '2026-01-01', to: '2026-01-10' }, today)).toBe(false);
    const items = [{ date: '2026-01-01' }, { date: '2026-01-10' }, { date: '2026-01-11' }];
    expect(inRange(items, { from: '2026-01-01', to: '2026-01-10' })).toHaveLength(2);
  });
});
