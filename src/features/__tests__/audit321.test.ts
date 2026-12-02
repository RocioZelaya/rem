import { splitPercent } from '../girlmath/balances';
import { cycleMarks, predict, type Period, type Sign } from '../cycle/predict';
import { questIndexFor } from '../quest/quest';
import { addDaysKey } from '@/lib/dates';

// arreglos del audit de v3.21
const P = (start: string, end?: string): Period => ({ start, end: end ?? null }) as Period;

describe('ciclo: ovulación detectada y regla en curso', () => {
  const periods = [P('2026-07-01', '2026-07-05'), P('2026-08-02', '2026-08-06'), P('2026-09-03', '2026-09-07'), P('2026-10-05', '2026-10-09')];

  it('las fases del ciclo actual siguen a la ovulación detectada', () => {
    const lh: Sign[] = [{ date: '2026-10-16', kind: 'lh', value: 1 }];
    const pred = predict(periods, '2026-10-20', lh)!;
    expect(pred.ovulation).toBe('2026-10-17');
    expect(pred.ovulationDay).toBe(12);
    expect(pred.currentPhase).toBe('lutea');
    const m = cycleMarks(periods, pred, '2026-10-01', '2026-10-31', '2026-10-20', lh);
    expect(m['2026-10-17'].phase).toBe('ovular');
    expect(m['2026-10-22'].phase).toBe('lutea');
  });

  it('sin señal, la fórmula de siempre', () => {
    expect(predict(periods, '2026-10-20')!.ovulationDay).toBeNull();
  });

  it('una regla en curso más larga que el promedio sigue siendo menstrual', () => {
    const open = [...periods.slice(0, 3), P('2026-10-05')];
    const today = addDaysKey('2026-10-05', 6); // día 7, promedio 5
    const pred = predict(open, today)!;
    expect(pred.currentPhase).toBe('menstrual');
    expect(cycleMarks(open, pred, '2026-10-01', '2026-10-31', today)[today].period).toBe('logged');
  });
});

describe('girl math: porcentajes', () => {
  it('nunca da una parte negativa y suma el total', () => {
    const r = splitPercent(0.05, { a: 30, b: 30, c: 30, d: 10 });
    expect(r.every((x) => x.amount >= 0)).toBe(true);
    expect(Math.round(r.reduce((s, x) => s + x.amount, 0) * 100)).toBe(5);
  });
  it('70/30 de 1000 sigue igual', () => {
    expect(splitPercent(1000, { a: 70, b: 30 }).map((x) => x.amount)).toEqual([700, 300]);
  });
});

describe('quest: "otra" siempre cambia', () => {
  it('ningún reroll repite la anterior', () => {
    for (let d = 0; d < 60; d++) {
      const date = addDaysKey('2026-01-01', d);
      for (let r = 1; r < 8; r++) expect(questIndexFor(date, r, 60)).not.toBe(questIndexFor(date, r - 1, 60));
    }
  });
});
