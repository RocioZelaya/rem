import type { WellnessRow } from '@/db/wellness';
import { skinByDay, sleepByDay } from '../gains/parse';
import { insight, latest, METRICS, phaseAverages, series } from '../gains/summary';

const periods = [
  { start: '2026-09-01', end: '2026-09-05' },
  { start: '2026-09-29', end: '2026-10-03' },
];

describe('datos de Fitbit por día', () => {
  it('sueño: minutos dormidos el día que te despertaste, sin los ratos despierta', () => {
    const m = sleepByDay([
      {
        startTime: '2026-10-29T02:00:00.000Z',
        endTime: '2026-10-29T10:00:00.000Z',
        stages: [{ startTime: '2026-10-29T05:00:00.000Z', endTime: '2026-10-29T05:30:00.000Z', stage: 1 }],
      },
    ]);
    expect([...m.values()]).toEqual([450]);
  });

  it('temperatura de la piel: promedio de la noche', () => {
    const m = skinByDay([{ endTime: '2026-10-29T10:00:00.000Z', deltas: [{ delta: { inCelsius: 0.2 } }, { delta: { inCelsius: 0.4 } }] }]);
    expect([...m.values()]).toEqual([0.3]);
  });
});

describe('resumen de gains', () => {
  const rows: WellnessRow[] = [
    // menstrual: duerme más; lútea: menos
    ...['2026-09-01', '2026-09-02', '2026-09-03'].map((date) => ({ date, metric: 'sleep' as const, value: 480 })),
    ...['2026-09-10', '2026-09-11', '2026-09-12'].map((date) => ({ date, metric: 'sleep' as const, value: 450 })),
    ...['2026-09-20', '2026-09-21', '2026-09-22'].map((date) => ({ date, metric: 'sleep' as const, value: 400 })),
    { date: '2026-10-30', metric: 'steps', value: 8432 },
  ];

  it('lo más reciente de cada métrica', () => {
    expect(latest(rows, '2026-10-30')).toEqual({ steps: 8432 });
  });

  it('serie con huecos y fase de cada día', () => {
    const s = series(rows, 'sleep', 3, '2026-09-03', periods, null);
    expect(s.map((p) => p.value)).toEqual([480, 480, 480]);
    expect(s[0].phase).toBe('menstrual');
  });

  it('frase con la fase que más se aparta', () => {
    const avg = phaseAverages(rows, 'sleep', periods, null);
    expect(avg.lutea).toBe(400);
    expect(insight('sleep', avg)).toEqual({ phase: 'lutea', text: 'en la fase lútea dormís 65 min menos que en el resto del ciclo' });
  });

  it('sin diferencias notables no dice nada', () => {
    expect(insight('sleep', { menstrual: 450, lutea: 455 })).toBeNull();
  });

  it('formatos', () => {
    expect(METRICS.sleep.format(440)).toBe('7 h 20');
    expect(METRICS.skin.format(0.3)).toBe('+0,3 °C');
  });
});
