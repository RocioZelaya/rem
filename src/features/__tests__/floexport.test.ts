import { floSymptomLabel, parseFloExport } from '../cycle/floExport';

// recorte del export real de Flo (v2): ciclos en operationalData y registros en pointEventsManualData
const v2 = JSON.stringify({
  operationalData: {
    cycles: [
      { period_start_date: '2026-09-29 00:00:00.0', period_end_date: '2026-10-04 00:00:00.0', pregnant: false },
      { period_start_date: '2026-10-31 00:00:00.0', period_end_date: '2026-11-04 00:00:00.0', pregnant: false },
    ],
    user_attributes: [{ name: 'some_flag', value: '1', created_at: '2026-01-01 00:00:00' }],
  },
  pointEventsManualData: {
    point_events_manual_v2: [
      { date: '2026-10-01 00:00:00', local_date: '2026-10-01 00:00:00', category: 'Symptom', subcategory: 'TenderBreasts', properties: {} },
      { date: '2026-10-01 00:00:00', local_date: '2026-10-01 00:00:00', category: 'Mood', subcategory: 'Sad', properties: {} },
      { date: '2026-10-02 00:00:00', local_date: '2026-10-02 00:00:00', category: 'Sport', subcategory: 'Yoga', properties: {} },
      { date: '2026-10-02 00:00:00', local_date: '2026-10-02 00:00:00', category: 'Sex', subcategory: 'SexProtected', properties: {} },
      { date: '2026-10-03 00:00:00', local_date: '2026-10-03 00:00:00', category: 'Sleep', subcategory: 'Sleep', properties: {} },
      { date: '2026-10-14 00:00:00', local_date: '2026-10-14 00:00:00', category: 'Fluid', subcategory: 'Sticky', properties: {} },
      { date: '2026-10-14 00:00:00', local_date: '2026-10-14 00:00:00', category: 'Fluid', subcategory: 'Eggwhite', properties: {} },
      { date: '2026-10-15 00:00:00', local_date: '2026-10-15 00:00:00', category: 'OvulationTest', subcategory: 'OvulationTestPositive', properties: {} },
      { date: '2026-10-20 00:00:00', local_date: '2026-10-20 00:00:00', category: 'Fluid', subcategory: 'Bloody', properties: {} },
      { date: '2026-10-21 00:00:00', local_date: '2026-10-21 00:00:00', category: 'Symptom', subcategory: 'SomethingNew', properties: {} },
      { date: '2026-10-12 00:00:00', local_date: '2026-10-12 00:00:00', category: 'Sex', subcategory: 'SexProtected', properties: {} },
      { date: '2026-10-12 00:00:00', local_date: '2026-10-12 00:00:00', category: 'Sex', subcategory: 'SexUnprotected', properties: {} },
      { date: '2026-10-12 00:00:00', local_date: '2026-10-12 00:00:00', category: 'Sex', subcategory: 'HighDrive', properties: {} },
      { date: '2026-10-13 00:00:00', local_date: '2026-10-13 00:00:00', category: 'Sex', subcategory: 'Masturbation', properties: {} },
      { date: '2026-10-22 00:00:00', local_date: '2026-10-22 00:00:00', category: 'Disturber', subcategory: 'Alcohol', properties: {} },
      { date: '2026-10-22 00:00:00', local_date: '2026-10-22 00:00:00', category: 'Disturber', subcategory: 'Travel', properties: {} },
      { date: '2026-10-29 00:00:00', local_date: '2026-10-29 00:00:00', category: 'PregnancyTest', subcategory: 'PregnancyTestNegative', properties: {} },
      { date: '2026-10-29 00:00:00', local_date: '2026-10-29 00:00:00', category: 'Pill', subcategory: 'PillMissed', properties: {} },
    ],
  },
});

const txt = [
  'cycle 0',
  'Period start date: 2026-09-29 00:00:00.0',
  'Period end date: 2026-10-04 00:00:00.0',
  'Pregnant: False',
  'Period intensity: ',
  '---------------',
  '0 - 2026-10-01 00:00:00 - 2026-10-01 00:00:00 - Symptom - TenderBreasts - ',
  '1 - 2026-10-02 00:00:00 - 2026-10-02 00:00:00 - Disturber - Alcohol - ',
  '2 - 2026-10-14 00:00:00 - 2026-10-14 00:00:00 - Fluid - Eggwhite - ',
].join('\r\n');

describe('export de Flo (v2)', () => {
  const r = parseFloExport(v2);

  it('lee los ciclos', () => {
    expect(r.periods).toEqual([
      { start: '2026-09-29', end: '2026-10-04' },
      { start: '2026-10-31', end: '2026-11-04' },
    ]);
  });

  it('"lo que solés sentir" muestra el síntoma, no la categoría, y deja afuera deporte, relaciones, alteraciones y sueño (la libido sí)', () => {
    expect(new Set(r.symptoms.map((s) => s.name))).toEqual(new Set(['ánimo: triste', 'pechos sensibles', 'something new', 'libido alta']));
  });

  it('relaciones, alteraciones, test de embarazo y anticonceptivos van como señales (FAS-15)', () => {
    expect(r.signs).toEqual(
      expect.arrayContaining([
        { date: '2026-10-02', kind: 'sex', value: 2 },
        // el mismo día con y sin protección: queda sin (cuenta para el riesgo)
        { date: '2026-10-12', kind: 'sex', value: 1 },
        // alcohol + viaje
        { date: '2026-10-22', kind: 'alter', value: 5 },
        { date: '2026-10-29', kind: 'preg', value: 2 },
        { date: '2026-10-29', kind: 'pill', value: 2 },
      ]),
    );
    // la masturbación no es "relaciones"
    expect(r.signs.find((s) => s.date === '2026-10-13')).toBeUndefined();
  });

  it('moco y test de ovulación van como señales (el moco más fértil del día)', () => {
    expect(r.signs).toEqual(
      expect.arrayContaining([
        { date: '2026-10-14', kind: 'mucus', value: 5 },
        { date: '2026-10-15', kind: 'lh', value: 1 },
        { date: '2026-10-20', kind: 'spotting', value: 1 },
      ]),
    );
    expect(r.signs.filter((s) => ['mucus', 'lh', 'spotting'].includes(s.kind))).toHaveLength(3);
  });

  it('nombres desconocidos se vuelven legibles', () => {
    expect(floSymptomLabel('IncreasedAppetite')).toBe('más hambre');
    expect(floSymptomLabel('BrandNewThing')).toBe('brand new thing');
  });
});

describe('res.txt de Flo', () => {
  it('lee el mismo contenido en texto', () => {
    const r = parseFloExport(txt);
    expect(r.periods).toEqual([{ start: '2026-09-29', end: '2026-10-04' }]);
    expect(r.symptoms).toEqual([{ date: '2026-10-01', name: 'pechos sensibles' }]);
    expect(r.signs).toEqual([
      { date: '2026-10-02', kind: 'alter', value: 1 },
      { date: '2026-10-14', kind: 'mucus', value: 5 },
    ]);
  });
});
