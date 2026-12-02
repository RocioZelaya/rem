import { dayRange, firstSince, monthRange, nextSince, visibleDays } from '@/features/fridgle/range';

const days = ['2026-11-22', '2026-11-20', '2026-11-16', '2026-10-01', '2026-02-28'].map((date) => ({ date }));

describe('fridgle: qué poemas se ven (FRI-04/05)', () => {
  it('sin filtro, los últimos 7 días', () => {
    const since = firstSince('2026-11-22');
    expect(since).toBe('2026-11-16');
    expect(visibleDays(days, null, since).map((d) => d.date)).toEqual(['2026-11-22', '2026-11-20', '2026-11-16']);
  });

  it('cargar más salta hasta la semana del poema anterior', () => {
    const dates = days.map((d) => d.date);
    expect(nextSince('2026-11-16', dates)).toBe('2026-09-25');
    expect(nextSince('2026-09-25', dates)).toBe('2026-02-22');
    expect(nextSince('2026-02-22', dates)).toBeNull();
  });

  it('cargar más de a 7 días cuando hay poemas en la semana', () => {
    expect(nextSince('2026-11-16', ['2026-11-12'])).toBe('2026-11-09');
  });

  it('un mes entero, también febrero', () => {
    expect(monthRange(2026, 1)).toEqual({ from: '2026-02-01', to: '2026-02-28', month: true });
    expect(visibleDays(days, monthRange(2026, 10), '2099-01-01').map((d) => d.date)).toEqual(['2026-11-22', '2026-11-20', '2026-11-16']);
  });

  it('un rango, aunque venga dado vuelta', () => {
    expect(dayRange('2026-11-20', '2026-10-01')).toEqual({ from: '2026-10-01', to: '2026-11-20' });
    expect(visibleDays(days, dayRange('2026-11-20', '2026-10-01'), '').map((d) => d.date)).toEqual(['2026-11-20', '2026-11-16', '2026-10-01']);
  });
});
