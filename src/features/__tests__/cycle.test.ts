import { parseFloExport, topSymptoms } from '../cycle/floExport';
import { cycleMarks, detectOvulation, phaseOn, predict, pregnancyRisk, weightedMean, type Sign } from '../cycle/predict';
import { isDismissed, overlapsManual } from '@/db/cycle';

const periods = [
  { start: '2026-06-01', end: '2026-06-05' },
  { start: '2026-06-29', end: '2026-07-03' },
  { start: '2026-07-27', end: '2026-07-31' },
  { start: '2026-08-24', end: '2026-08-28' },
];

describe('ovulación por señales', () => {
  it('test LH positivo: al día siguiente', () => {
    const s: Sign[] = [{ date: '2026-06-12', kind: 'lh', value: 3 }, { date: '2026-06-14', kind: 'lh', value: 1 }];
    expect(detectOvulation(s, '2026-06-01', '2026-06-29')).toBe('2026-06-15');
  });

  it('suba de temperatura 3 sobre 6', () => {
    const temps = [36.3, 36.4, 36.3, 36.35, 36.4, 36.3, 36.6, 36.65, 36.7];
    const s: Sign[] = temps.map((t, i) => ({ date: `2026-06-${String(8 + i).padStart(2, '0')}`, kind: 'bbt', value: t }));
    expect(detectOvulation(s, '2026-06-01', '2026-06-29')).toBe('2026-06-13');
  });

  it('suba de la temperatura de la piel (variación de Fitbit)', () => {
    const deltas = [-0.2, -0.1, -0.2, -0.15, -0.1, -0.2, 0.2, 0.25, 0.3];
    const s: Sign[] = deltas.map((t, i) => ({ date: `2026-06-${String(8 + i).padStart(2, '0')}`, kind: 'skin', value: t }));
    expect(detectOvulation(s, '2026-06-01', '2026-06-29')).toBe('2026-06-13');
  });

  it('último día de flujo clara de huevo', () => {
    const s: Sign[] = [
      { date: '2026-06-12', kind: 'mucus', value: 5 },
      { date: '2026-06-13', kind: 'mucus', value: 5 },
      { date: '2026-06-15', kind: 'mucus', value: 2 },
    ];
    expect(detectOvulation(s, '2026-06-01', '2026-06-29')).toBe('2026-06-13');
  });

  it('sin señales: null', () => {
    expect(detectOvulation([], '2026-06-01', '2026-06-29')).toBeNull();
  });
});

describe('predicción con tus datos', () => {
  it('lútea personal a partir de tests LH', () => {
    // LH positivo el día 16 → ovulación el 17 → 12 días hasta la regla siguiente
    const s: Sign[] = ['2026-06-16', '2026-07-14', '2026-08-11'].map((d) => ({ date: d, kind: 'lh', value: 1 }));
    const p = predict(periods, '2026-09-01', s)!;
    expect(p.luteal).toBe(12);
    expect(p.ovulationsDetected).toBe(3);
    expect(p.ovulation).toBe('2026-09-09');
  });

  it('sin señales usa 14 y los ciclos recientes pesan más', () => {
    const p = predict([{ start: '2026-06-01', end: null }, { start: '2026-06-27', end: null }, { start: '2026-07-27', end: null }], '2026-08-01')!;
    expect(p.luteal).toBe(14);
    expect(p.cycleLength).toBe(Math.round(weightedMean([26, 30])));
    expect(p.cycleSd).toBe(2);
    expect(p.nextEarliest < p.nextPeriod && p.nextPeriod < p.nextLatest).toBe(true);
  });
});

describe('export de Flo', () => {
  const raw = JSON.stringify({
    data: {
      periods: [{ startDate: '2026-06-01T00:00:00Z', endDate: '2026-06-05T00:00:00Z' }, { startDate: '2026-06-29', endDate: '2026-07-03' }],
      notes: [
        { date: '2026-06-02', symptom: 'Cramps' },
        { date: '2026-06-30', category: 'Cramps' },
        { date: '2026-06-20', type: 'BLOATING' },
        { date: '2026-06-20', type: 'weight' },
      ],
    },
  });

  it('reconoce períodos y síntomas', () => {
    const r = parseFloExport(raw);
    expect(r.periods.map((p) => p.start)).toEqual(['2026-06-01', '2026-06-29']);
    expect(r.symptoms.map((s) => s.name).sort()).toEqual(['bloating', 'cramps', 'cramps']);
  });

  it('fase de un día pasado', () => {
    expect(phaseOn('2026-06-02', periods, null)).toBe('menstrual');
    expect(phaseOn('2026-06-25', periods, null)).toBe('lutea');
    expect(phaseOn('2026-05-01', periods, null)).toBeNull();
  });

  it('síntomas que se repiten en una fase', () => {
    const { symptoms } = parseFloExport(raw);
    expect(topSymptoms('menstrual', symptoms, periods, null)).toEqual([{ name: 'cramps', cycles: 2 }]);
  });
});

describe('lo anotado a mano gana sobre Flo', () => {
  const manual = [{ start_date: '2026-10-02', end_date: '2026-10-06' }];
  it('descarta lo de Flo que se superpone', () => {
    expect(overlapsManual({ start: '2026-10-01', end: '2026-10-05' }, manual)).toBe(true);
    expect(overlapsManual({ start: '2026-10-09', end: null }, manual)).toBe(true);
  });
  it('deja lo de otros meses', () => {
    expect(overlapsManual({ start: '2026-10-30', end: '2026-11-03' }, manual)).toBe(false);
  });
  it('una regla abierta cubre los días siguientes', () => {
    expect(overlapsManual({ start: '2026-10-05', end: '2026-10-09' }, [{ start_date: '2026-10-02', end_date: null }])).toBe(true);
  });
});

describe('reglas de Flo borradas', () => {
  const dismissed = [{ key: '2026-10-01', start: '2026-10-03', end: '2026-10-07' }];
  it('no vuelve la misma regla (por su marca, aunque la hayas movido)', () => {
    expect(isDismissed({ start: '2026-10-01', end: '2026-10-05' }, dismissed)).toBe(true);
  });
  it('tampoco una de Flo superpuesta (±3 días)', () => {
    expect(isDismissed({ start: '2026-10-09', end: '2026-10-12' }, dismissed)).toBe(true);
  });
  it('las de otros meses siguen entrando', () => {
    expect(isDismissed({ start: '2026-10-29', end: '2026-11-02' }, dismissed)).toBe(false);
    expect(isDismissed({ start: '2026-10-01', end: null }, [])).toBe(false);
  });
});

describe('regla atrasada', () => {
  const list = [{ start: '2026-10-01', end: '2026-10-05' }];
  const today = '2026-11-03';
  const pred = predict(list, today)!;
  const marks = cycleMarks(list, pred, '2026-10-01', '2026-12-31', today);

  it('el encabezado dice atrasada y lútea', () => {
    expect(pred.daysUntilNext).toBe(-5);
    expect(pred.currentPhase).toBe('lutea');
    expect(pred.projectedNext).toBe(today);
  });

  it('desde el día esperado hasta hoy sigue la lútea, sin regla pintada', () => {
    for (const k of ['2026-10-29', '2026-10-30', '2026-11-01', '2026-11-02', today]) expect(marks[k].phase).toBe('lutea');
    expect(marks['2026-10-29'].period).toBe('late');
    expect(marks['2026-10-30'].period).toBeUndefined();
    expect(marks['2026-11-02'].period).toBeUndefined();
  });

  it('lo que viene se proyecta como si llegara hoy', () => {
    expect(marks[today].period).toBe('expected');
    expect(marks['2026-11-07'].period).toBe('expected');
    expect(marks['2026-11-04'].phase).toBe('menstrual');
    expect(marks['2026-11-12']?.ovulation).toBeUndefined();
    expect(marks['2026-11-17'].ovulation).toBe(true);
    expect(marks['2026-11-12'].fertile).toBe(true);
    expect(marks['2026-12-01'].period).toBe('expected');
  });

  it('sin atraso no cambia nada', () => {
    const p = predict(list, '2026-10-20')!;
    const m = cycleMarks(list, p, '2026-10-01', '2026-12-31', '2026-10-20');
    expect(p.projectedNext).toBe('2026-10-29');
    expect(m['2026-10-29'].period).toBe('expected');
    expect(m['2026-10-29'].phase).toBe('menstrual');
    expect(m['2026-11-12'].ovulation).toBe(true);
    expect(m['2026-10-15'].ovulation).toBe(true);
    expect(m['2026-11-26'].period).toBe('expected');
  });
});

describe('fase menstrual con la regla que ya terminó (PEN-08)', () => {
  // promedio 5 días; la última duró 3
  const list = [...periods, { start: '2026-09-21', end: '2026-09-23' }];

  it('el día 4 ya es folicular (antes figuraba menstrual por el promedio)', () => {
    const p = predict(list, '2026-09-24')!;
    expect(p.periodLength).toBe(5);
    expect(p.currentPeriodLength).toBe(3);
    expect(p.currentPhase).toBe('folicular');
    const m = cycleMarks(list, p, '2026-09-21', '2026-09-30', '2026-09-24');
    expect(m['2026-09-23'].phase).toBe('menstrual');
    expect(m['2026-09-24'].phase).toBe('folicular');
    expect(m['2026-09-25'].phase).toBe('folicular');
    expect(phaseOn('2026-09-24', list, p)).toBe('folicular');
  });

  it('con la regla en curso (sin fin) sigue el promedio', () => {
    const open = [...periods, { start: '2026-09-21', end: null }];
    const p = predict(open, '2026-09-24')!;
    expect(p.currentPeriodLength).toBe(5);
    expect(p.currentPhase).toBe('menstrual');
    expect(phaseOn('2026-09-25', open, p)).toBe('menstrual');
    expect(phaseOn('2026-09-26', open, p)).toBe('folicular');
  });
});

describe('aviso de embarazo (FAS-16)', () => {
  // ciclos de 28: ovulación estimada el 7 de sep, ventana fértil del 2 al 8
  const today = '2026-09-10';
  const sign = (date: string, kind: Sign['kind'], value: number): Sign => ({ date, kind, value });

  it('sin relaciones o con protección: sin riesgo', () => {
    expect(pregnancyRisk(periods, [], today)).toEqual({ high: false, suggestTest: false, positive: null, influences: 0 });
    expect(pregnancyRisk(periods, [sign('2026-09-05', 'sex', 2)], today)!.high).toBe(false);
  });

  it('sin protección dentro de la ventana fértil: chance alta; fuera, no', () => {
    expect(pregnancyRisk(periods, [sign('2026-09-05', 'sex', 1)], today)!.high).toBe(true);
    expect(pregnancyRisk(periods, [sign('2026-08-27', 'sex', 1)], today)!.high).toBe(false);
    // del ciclo anterior no cuenta
    expect(pregnancyRisk(periods, [sign('2026-08-10', 'sex', 1)], today)!.high).toBe(false);
  });

  it('la ovulación no se mueve', () => {
    expect(predict(periods, today, [sign('2026-09-05', 'sex', 1)])!.ovulation).toBe(predict(periods, today)!.ovulation);
  });

  it('regla atrasada con riesgo: sugiere un test; con alteraciones, puede influir', () => {
    const late = '2026-09-25';
    const r = pregnancyRisk(periods, [sign('2026-09-05', 'sex', 1), sign('2026-09-12', 'alter', 2), sign('2026-09-15', 'alter', 4)], late)!;
    expect(r.suggestTest).toBe(true);
    expect(r.influences).toBe(6);
    // sin atraso, las alteraciones no se mencionan
    expect(pregnancyRisk(periods, [sign('2026-09-12', 'alter', 2)], today)!.influences).toBe(0);
  });

  it('test positivo: la predicción de la regla se pausa; un negativo después la reanuda', () => {
    const late = '2026-09-25';
    const pos = [sign('2026-09-05', 'sex', 1), sign('2026-09-23', 'preg', 1)];
    const p = predict(periods, late, pos)!;
    expect(p.paused).toBe('2026-09-23');
    const r = pregnancyRisk(periods, pos, late)!;
    expect(r.positive).toBe('2026-09-23');
    expect(r.suggestTest).toBe(false);
    const m = cycleMarks(periods, p, '2026-09-01', '2026-11-30', late);
    expect(m['2026-09-21']?.period).toBeUndefined();
    expect(Object.values(m).some((x) => x.period === 'expected' || x.period === 'late')).toBe(false);

    const neg = [...pos, sign('2026-09-24', 'preg', 2)];
    expect(predict(periods, late, neg)!.paused).toBeNull();
    expect(cycleMarks(periods, predict(periods, late, neg), '2026-09-01', '2026-11-30', late)['2026-09-21'].period).toBe('late');
  });

  it('un positivo de un ciclo anterior no pausa nada', () => {
    expect(predict(periods, today, [sign('2026-08-20', 'preg', 1)])!.paused).toBeNull();
  });
});

describe('corazoncito en el calendario (CAL-03)', () => {
  it('marca los días con relaciones sin pisar los otros marcadores', () => {
    const p = predict(periods, '2026-09-10')!;
    const m = cycleMarks(periods, p, '2026-08-20', '2026-09-30', '2026-09-10', [
      { date: '2026-08-25', kind: 'sex', value: 2 },
      { date: '2026-09-07', kind: 'sex', value: 1 },
      { date: '2026-09-08', kind: 'alter', value: 1 },
    ]);
    expect(m['2026-08-25']).toMatchObject({ sex: true, period: 'logged' });
    expect(m['2026-09-07']).toMatchObject({ sex: true, ovulation: true, fertile: true });
    expect(m['2026-09-08'].sex).toBeUndefined();
  });
});
