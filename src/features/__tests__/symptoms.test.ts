import { openFake } from './sqlFake';
import { dayLogs, signs, symptoms } from '@/db/cycle';
import { floImportSummary, topSymptoms, withManual } from '../cycle/floExport';
import { predict, type Sign } from '../cycle/predict';
import { emptyLog, fromStored, logLabels, parseTemp, signLabels, storedKeys, toSigns, type DayLog } from '../cycle/symptoms';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

const SCHEMA = `
  CREATE TABLE cycle_signs (date TEXT NOT NULL, kind TEXT NOT NULL, value REAL NOT NULL, source TEXT NOT NULL, PRIMARY KEY (date, kind, source));
  CREATE TABLE flo_symptoms (date TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (date, name));
  CREATE TABLE symptom_logs (date TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY (date, key));
`;

beforeAll(() => openFake(SCHEMA));

const periods = [
  { start: '2026-06-01', end: '2026-06-05' },
  { start: '2026-06-29', end: '2026-07-03' },
  { start: '2026-07-27', end: '2026-07-31' },
  { start: '2026-08-24', end: '2026-08-28' },
];
const TODAY = '2026-09-10';
const log = (p: Partial<DayLog>): DayLog => ({ ...emptyLog(), ...p });
const saveDay = (date: string, p: Partial<DayLog>) => dayLogs.save(date, storedKeys(log(p)), toSigns(date, log(p)));

beforeEach(() => {
  for (const d of ['2026-09-02', '2026-09-04', '2026-09-05']) dayLogs.save(d, [], []);
  signs.replace('flo', []);
  symptoms.replace([]);
});

describe('registro de síntomas del día (FAS-14)', () => {
  it('guarda y vuelve a leer síntomas, moco, test y temperatura', () => {
    saveDay('2026-09-04', { keys: ['Cramps', 'Sad'], fluid: 'Eggwhite', lh: 'high', bbt: 36.55 });
    const { keys, signs: s } = dayLogs.get('2026-09-04');
    const back = fromStored(keys, s);
    expect(back).toEqual({ keys: ['Cramps', 'Sad'], preg: null, fluid: 'Eggwhite', lh: 'high', bbt: 36.55 });
    expect(logLabels(back)).toEqual(['cólicos', 'triste', 'moco: clara de huevo', 'test: alto', '36,55 °C']);
  });

  it('manchado va como señal de manchado; guardar vacío borra el día', () => {
    saveDay('2026-09-05', { fluid: 'Bloody' });
    expect(dayLogs.get('2026-09-05').signs).toEqual([{ date: '2026-09-05', kind: 'spotting', value: 1 }]);
    dayLogs.save('2026-09-05', [], []);
    expect(dayLogs.get('2026-09-05')).toEqual({ keys: [], signs: [] });
  });

  it('temperatura en el formato del idioma, dentro de rango', () => {
    expect(parseTemp('36,6')).toBe(36.6);
    expect(parseTemp('36.6 °C')).toBe(36.6);
    expect(parseTemp('')).toBeNull();
    expect(parseTemp('41')).toBeUndefined();
    expect(parseTemp('abc')).toBeUndefined();
  });
});

describe('relaciones, test de embarazo, anticonceptivos y alteraciones (FAS-15)', () => {
  it('se guardan como claves y, sin protección, test y alteraciones, también como señales manuales', () => {
    saveDay('2026-09-04', { keys: ['SexUnprotected', 'SexProtected', 'HighDrive', 'PillMissed', 'Stress', 'Travel'], preg: 'PregnancyTestNegative' });
    const { keys, signs: s } = dayLogs.get('2026-09-04');
    expect(keys).toEqual(['HighDrive', 'PillMissed', 'PregnancyTestNegative', 'SexProtected', 'SexUnprotected', 'Stress', 'Travel']);
    expect(s).toEqual([
      { date: '2026-09-04', kind: 'alter', value: 6 },
      { date: '2026-09-04', kind: 'preg', value: 2 },
      { date: '2026-09-04', kind: 'sex', value: 1 },
    ]);
    const back = fromStored(keys, s);
    expect(back.preg).toBe('PregnancyTestNegative');
    expect(back.keys).not.toContain('PregnancyTestNegative');
    expect(logLabels(back)).toEqual([
      'libido alta',
      'pastilla olvidada',
      'relaciones con protección',
      'relaciones sin protección',
      'estrés',
      'viaje',
      'test de embarazo: negativo',
    ]);
    // en "síntomas:" de la sheet del día solo va la libido
    expect(logLabels(back, true)).toEqual(['libido alta']);
  });

  it('con protección: señal 2; sin relaciones no hay señal', () => {
    saveDay('2026-09-05', { keys: ['SexProtected', 'Masturbation'] });
    expect(dayLogs.get('2026-09-05').signs).toEqual([{ date: '2026-09-05', kind: 'sex', value: 2 }]);
    saveDay('2026-09-05', { keys: ['Masturbation'] });
    expect(dayLogs.get('2026-09-05').signs).toEqual([]);
  });

  it('lo que vino de Flo se lee en la sheet del día; si anotaste lo mismo en rem, gana lo tuyo', () => {
    signs.replace('flo', [
      { date: '2026-09-02', kind: 'sex', value: 1 },
      { date: '2026-09-02', kind: 'alter', value: 1 },
      { date: '2026-09-02', kind: 'pill', value: 5 },
      { date: '2026-09-02', kind: 'mucus', value: 5 },
    ]);
    expect(signLabels(signs.importedExtras('2026-09-02'))).toEqual(['alcohol', 'pastilla tomada', 'anticoncepción de emergencia', 'relaciones sin protección']);
    saveDay('2026-09-02', { keys: ['SexProtected'] });
    expect(signs.importedExtras('2026-09-02').map((s) => s.kind)).toEqual(['alter', 'pill']);
  });
});

describe('señales manuales en la predicción (FAS-10)', () => {
  it('sin señales: ovulación 14 días antes de la próxima', () => {
    expect(predict(periods, TODAY, signs.list())?.ovulation).toBe('2026-09-07');
  });

  it('clara de huevo anotada a mano mueve la ovulación', () => {
    saveDay('2026-09-04', { fluid: 'Eggwhite' });
    expect(predict(periods, TODAY, signs.list())?.ovulation).toBe('2026-09-04');
  });

  it('test positivo anotado a mano: al día siguiente', () => {
    saveDay('2026-09-02', { lh: 'positive' });
    expect(predict(periods, TODAY, signs.list())?.ovulation).toBe('2026-09-03');
  });

  it('el mismo día y tipo, lo manual gana sobre Flo (moco y manchado cuentan como flujo)', () => {
    signs.replace('flo', [
      { date: '2026-09-02', kind: 'lh', value: 1 },
      { date: '2026-09-04', kind: 'mucus', value: 5 },
      { date: '2026-09-05', kind: 'mucus', value: 5 },
    ]);
    expect(predict(periods, TODAY, signs.list())?.ovulation).toBe('2026-09-03');
    saveDay('2026-09-02', { lh: 'negative' });
    saveDay('2026-09-05', { fluid: 'Bloody' });
    const list = signs.list();
    expect(list).toEqual(
      expect.arrayContaining<Sign>([
        { date: '2026-09-02', kind: 'lh', value: 3 },
        { date: '2026-09-04', kind: 'mucus', value: 5 },
        { date: '2026-09-05', kind: 'spotting', value: 1 },
      ]),
    );
    expect(list).toHaveLength(3);
    // queda la clara de huevo de Flo del 4 (ese día no anotaste nada)
    expect(predict(periods, TODAY, list)?.ovulation).toBe('2026-09-04');
  });

  it('reimportar Flo no borra lo anotado en rem', () => {
    saveDay('2026-09-04', { keys: ['Cramps'], fluid: 'Creamy' });
    signs.replace('flo', [{ date: '2026-09-04', kind: 'mucus', value: 5 }]);
    symptoms.replace([{ date: '2026-09-04', name: 'pechos sensibles' }]);
    expect(dayLogs.get('2026-09-04')).toEqual({ keys: ['Cramps'], signs: [{ date: '2026-09-04', kind: 'mucus', value: 3 }] });
    expect(signs.list()).toEqual([{ date: '2026-09-04', kind: 'mucus', value: 3 }]);
  });
});

describe('"lo que solés sentir" con lo anotado (FAS-03)', () => {
  const pred = predict(periods, TODAY);

  it('suma lo anotado a lo de Flo y unifica por etiqueta', () => {
    const flo = [
      { date: '2026-06-02', name: 'cólicos' },
      { date: '2026-06-30', name: 'pechos sensibles' },
    ];
    const manual = [
      { date: '2026-06-02', key: 'Cramps' },
      { date: '2026-06-30', key: 'Cramps' },
      { date: '2026-07-28', key: 'TenderBreasts' },
    ];
    const all = withManual(flo, manual);
    expect(all).toHaveLength(4);
    // relaciones y alteraciones no son síntomas; la libido sí
    expect(withManual([], [{ date: '2026-06-02', key: 'SexUnprotected' }, { date: '2026-06-02', key: 'Stress' }, { date: '2026-06-02', key: 'LowDrive' }])).toEqual([
      { date: '2026-06-02', name: 'libido baja' },
    ]);
    expect(topSymptoms('menstrual', all, periods, pred)).toEqual([
      { name: 'cólicos', cycles: 2 },
      { name: 'pechos sensibles', cycles: 2 },
    ]);
  });
});

describe('aviso al importar Flo (FAS-09)', () => {
  const base = {
    periods: [{ start: '2026-06-01', end: null }, { start: '2026-06-29', end: null }],
    symptoms: [{ date: '2026-06-02', name: 'cólicos' }],
  };

  it('separa moco y manchado; sin tests no los nombra', () => {
    const s = floImportSummary({
      ...base,
      signs: [
        { date: '2026-06-12', kind: 'mucus', value: 5 },
        { date: '2026-06-13', kind: 'mucus', value: 2 },
        { date: '2026-06-20', kind: 'spotting', value: 1 },
      ],
    });
    expect(s).toBe('2 períodos, 1 registro de síntomas, 2 días de moco y 1 de manchado. Lo que anotaste en rem queda como está.');
  });

  it('relaciones, tests de embarazo, anticonceptivos y alteraciones, solo si hubo', () => {
    const s = floImportSummary({
      ...base,
      signs: [
        { date: '2026-06-10', kind: 'sex', value: 1 },
        { date: '2026-06-11', kind: 'sex', value: 2 },
        { date: '2026-06-12', kind: 'preg', value: 2 },
        { date: '2026-06-12', kind: 'alter', value: 3 },
      ],
    });
    expect(s).toContain('de manchado. Además: 2 días con relaciones, 1 test de embarazo y 1 día con alteraciones. Lo que');
  });

  it('con tests de ovulación, los cuenta aparte', () => {
    const s = floImportSummary({ ...base, signs: [{ date: '2026-06-14', kind: 'lh', value: 1 }, { date: '2026-06-15', kind: 'lh', value: 3 }] });
    expect(s).toContain('0 días de moco y 0 de manchado. También 2 tests de ovulación.');
  });
});
