import { cycleMarks, groupFlowDays, predict } from '../cycle/predict';
import { moonInfo } from '../cycle/moon';
import * as X from '../brainrot/xBudget';

describe('predict', () => {
  it('sin datos devuelve null', () => {
    expect(predict([], '2026-10-24')).toBeNull();
  });

  it('con un solo período usa 28 días y marca estimado', () => {
    const p = predict([{ start: '2026-10-10', end: '2026-10-14' }], '2026-10-24')!;
    expect(p.status).toBe('estimated');
    expect(p.cycleLength).toBe(28);
    expect(p.nextPeriod).toBe('2026-11-07');
    expect(p.ovulation).toBe('2026-10-24');
    expect(p.dayOfCycle).toBe(15);
    expect(p.daysUntilNext).toBe(14);
    expect(p.currentPhase).toBe('ovular');
  });

  it('promedia ciclos y descarta los fuera de rango', () => {
    const p = predict(
      [
        { start: '2026-06-01', end: '2026-06-05' },
        { start: '2026-06-30', end: '2026-07-04' }, // 29
        { start: '2026-07-29', end: '2026-08-02' }, // 29
        { start: '2026-09-28', end: null }, // 61 -> descartado
        { start: '2026-10-28', end: null }, // futuro -> ignorado
      ],
      '2026-10-10',
    )!;
    expect(p.cycleLength).toBe(29);
    expect(p.lastStart).toBe('2026-09-28');
    expect(p.currentPhase).toBe('folicular');
  });

  it('detecta atraso', () => {
    const p = predict([{ start: '2026-09-01', end: null }], '2026-10-01')!;
    expect(p.daysUntilNext).toBe(-2);
    expect(p.currentPhase).toBe('lutea');
  });

  it('agrupa días de flujo en períodos', () => {
    expect(groupFlowDays(['2026-10-01', '2026-10-02', '2026-10-04', '2026-10-29'])).toEqual([
      { start: '2026-10-01', end: '2026-10-04' },
      { start: '2026-10-29', end: '2026-10-29' },
    ]);
  });

  it('marca regla esperada y ovulación en el calendario', () => {
    const periods = [{ start: '2026-10-10', end: '2026-10-14' }];
    const pred = predict(periods, '2026-10-24');
    const m = cycleMarks(periods, pred, '2026-10-01', '2026-11-30', '2026-10-24');
    expect(m['2026-10-12'].period).toBe('logged');
    expect(m['2026-10-24'].ovulation).toBe(true);
    expect(m['2026-11-07'].period).toBe('expected');
    expect(m['2026-10-20'].fertile).toBe(true);
  });
});

describe('moon', () => {
  it('reconoce una luna llena conocida (2026-10-26 aprox.)', () => {
    const m = moonInfo(new Date(Date.UTC(2026, 9, 26, 4)));
    expect(m.illumination).toBeGreaterThan(0.97);
  });
  it('reconoce una luna nueva conocida (2026-10-10 aprox.)', () => {
    const m = moonInfo(new Date(Date.UTC(2026, 9, 10, 16)));
    expect(m.illumination).toBeLessThan(0.03);
  });
});

describe('xBudget', () => {
  const t0 = 1_000_000;
  const cfg = { tweetsPerSession: 10, sessionSeconds: 180, cooldownMinutes: 60 };
  it('abre, cuenta tweets y bloquea al llegar al tope', () => {
    let s = X.start(X.initialX, t0, cfg);
    expect(s.status).toBe('active');
    s = X.seen(s, 9, t0 + 1000, cfg);
    expect(s.status).toBe('active');
    s = X.seen(s, 10, t0 + 2000, cfg);
    expect(s).toEqual({ status: 'locked', until: t0 + 3600_000 });
  });
  it('bloquea por tiempo y desbloquea a la hora', () => {
    let s = X.start(X.initialX, t0, cfg);
    s = X.normalize(s, t0 + 181_000, cfg);
    expect(s.status).toBe('locked');
    expect(X.start(s, t0 + 1000_000, cfg).status).toBe('locked');
    expect(X.start(s, t0 + 3600_000, cfg).status).toBe('active');
  });
  it('cerrar antes también consume la hora', () => {
    const s = X.end(X.start(X.initialX, t0, cfg), t0 + 5000, cfg);
    expect(s.status).toBe('locked');
    expect(X.secondsLeft(s, t0 + 5000, cfg)).toBe(3595);
  });
});
