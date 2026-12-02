import { groupByYearMonth } from '../girlmath/byPeriod';

describe('groupByYearMonth', () => {
  const e = (date: string, amount: number) => ({ id: date + amount, date, amount });

  it('agrupa por año y mes, más nuevos primero, con totales', () => {
    const y = groupByYearMonth([e('2025-12-31', 100), e('2026-10-02', 50.5), e('2026-09-30', 20), e('2026-10-28', 10)]);
    expect(y.map((g) => g.year)).toEqual(['2026', '2025']);
    expect(y[0].total).toBeCloseTo(80.5);
    expect(y[0].months.map((m) => [m.key, m.label, m.total])).toEqual([
      ['2026-10', 'octubre', 60.5],
      ['2026-09', 'septiembre', 20],
    ]);
    expect(y[0].months[0].items.map((i) => i.date)).toEqual(['2026-10-28', '2026-10-02']);
    expect(y[1].months[0].label).toBe('diciembre');
  });

  it('sin gastos devuelve vacío', () => {
    expect(groupByYearMonth([])).toEqual([]);
  });
});
