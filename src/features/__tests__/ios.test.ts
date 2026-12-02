import { firstOpenable, PAY_APPS } from '../fixed/payApps';
import { periodDays, sleepSessions, toHcRecords, wristDeltas, type HkSample } from '../health/hk.map';
import { sleepByDay, skinByDay } from '../gains/parse';
import { fileUri } from '../kindle/shareUri';
import { reduceSignsByDay } from '../cycle/healthConnect.types';

const src = (bundleIdentifier: string) => ({ source: { bundleIdentifier } });
const at = (s: string): HkSample => ({ startDate: s, endDate: s });

describe('HealthKit → registros de Health Connect (INT-09)', () => {
  it('flujo: deja afuera "sin flujo" y conserva la app de origen', () => {
    const recs = toHcRecords('MenstruationFlow', [
      { ...at('2026-10-01T03:00:00Z'), value: 3, sourceRevision: src('com.flo.health') },
      { ...at('2026-10-02T03:00:00Z'), value: 5 },
    ]);
    // HealthKit 3 (medio) → Health Connect 2
    expect(recs).toEqual([{ time: '2026-10-01T03:00:00.000Z', flow: 2, metadata: { dataOrigin: 'com.flo.health' } }]);
    expect(toHcRecords('MenstruationPeriod', [{ ...at('2026-10-01T03:00:00Z'), value: 3 }])).toEqual([]);
  });

  it('test de ovulación: el pico de LH es "positivo" (1) como en Health Connect', () => {
    const r = toHcRecords('OvulationTest', [1, 2, 3, 4].map((value) => ({ ...at('2026-10-10T10:00:00Z'), value })));
    expect(r.map((x) => x.result)).toEqual([3, 1, 0, 2]);
  });

  it('moco y temperatura basal', () => {
    expect(toHcRecords('CervicalMucus', [{ ...at('2026-10-10T10:00:00Z'), value: 5 }])[0].appearance).toBe(5);
    expect(toHcRecords('BasalBodyTemperature', [{ ...at('2026-10-10T10:00:00Z'), quantity: 36.6 }])[0].temperature).toEqual({ inCelsius: 36.6 });
  });

  it('sueño: junta tramos que se pisan (iPhone + Watch) y no cuenta despierta ni "en la cama"', () => {
    const s = (a: string, b: string, value: number): HkSample => ({ startDate: `2026-10-10T${a}:00Z`, endDate: `2026-10-10T${b}:00Z`, value });
    const sessions = sleepSessions([s('01:00', '03:00', 3), s('02:00', '04:00', 1), s('04:00', '04:30', 2), s('04:30', '06:00', 5), s('00:00', '07:00', 0)]);
    // el despertar de 04:00 a 04:30 es parte de la misma noche
    expect(sessions).toHaveLength(1);
    expect(sessions[0].stages).toHaveLength(1);
    const total = [...sleepByDay(sessions).values()].reduce((a, b) => a + b, 0);
    expect(total).toBe(180 + 90);
  });

  it('temperatura de muñeca: pasa de °C absolutos a variación sobre la mediana', () => {
    const recs = wristDeltas([35.0, 35.2, 35.6, 20].map((quantity, i) => ({ ...at(`2026-10-1${i}T08:00:00Z`), quantity })));
    expect(recs).toHaveLength(3);
    expect(recs.map((r) => r.deltas[0].delta.inCelsius)).toEqual([-0.2, 0, 0.4]);
    expect([...skinByDay(recs).values()]).toEqual([-0.2, 0, 0.4]);
  });

  it('una regla se escribe como un día de flujo por día, el primero marca el inicio', () => {
    expect(periodDays('2026-10-30', '2026-11-02')).toEqual([
      { day: '2026-10-30', first: true },
      { day: '2026-10-31', first: false },
      { day: '2026-11-01', first: false },
      { day: '2026-11-02', first: false },
    ]);
    expect(periodDays('2026-11-02', '2026-11-01')).toEqual([]);
  });
});

describe('audit de salud v3.17', () => {
  it('una noche con un despertar a las 23:40 cuenta entera para el día en que te despertás', () => {
    const t = (d: string, h: string) => new Date(`2026-10-${d}T${h}:00`).toISOString();
    const sessions = sleepSessions([
      { startDate: t('10', '22:30'), endDate: t('10', '23:40'), value: 3 },
      { startDate: t('10', '23:40'), endDate: t('11', '00:10'), value: 2 },
      { startDate: t('11', '00:10'), endDate: t('11', '07:00'), value: 4 },
      // la siesta del otro día es otra sesión
      { startDate: t('11', '15:00'), endDate: t('11', '15:40'), value: 1 },
    ]);
    expect(sessions).toHaveLength(2);
    const byDay = sleepByDay(sessions);
    expect([...byDay.keys()]).toEqual(['2026-10-11']);
    expect(byDay.get('2026-10-11')).toBe(70 + 410 + 40);
  });

  it('flujo: 1 sin especificar, 2 leve, 4 abundante', () => {
    expect(toHcRecords('MenstruationFlow', [1, 2, 4].map((value) => ({ ...at('2026-10-01T03:00:00Z'), value }))).map((r) => r.flow)).toEqual([0, 1, 3]);
  });

  it('señales por día: no se pierde el LH positivo ni el moco más fértil', () => {
    const d = '2026-10-12';
    const out = reduceSignsByDay([
      { date: d, kind: 'lh', value: 1 },
      { date: d, kind: 'lh', value: 3 },
      { date: '2026-10-13', kind: 'lh', value: 3 },
      { date: '2026-10-13', kind: 'lh', value: 2 },
      { date: '2026-10-13', kind: 'lh', value: 3 },
      { date: d, kind: 'mucus', value: 5 },
      { date: d, kind: 'mucus', value: 2 },
      { date: d, kind: 'bbt', value: 36.4 },
      { date: d, kind: 'bbt', value: 36.6 },
    ]);
    const get = (date: string, kind: string) => out.find((s) => s.date === date && s.kind === kind)?.value;
    expect(get(d, 'lh')).toBe(1);
    expect(get('2026-10-13', 'lh')).toBe(2);
    expect(get(d, 'mucus')).toBe(5);
    expect(get(d, 'bbt')).toBe(36.6);
    expect(out).toHaveLength(4);
  });
});

describe('pagar en iOS (GM-10)', () => {
  it('cada app (menos "otro") tiene paquete y URL schemes', () => {
    for (const a of PAY_APPS) expect(a.key === 'otro' ? a.ios.length === 0 && !a.pkg : a.ios.length > 0 && !!a.pkg).toBe(true);
  });

  it('usa el primer scheme que se puede abrir; null si ninguno (no instalada)', async () => {
    const installed = new Set(['mpago://']);
    const can = async (u: string) => installed.has(u);
    expect(await firstOpenable(['mercadopago', 'mpago'], can)).toBe('mpago://');
    expect(await firstOpenable(['brubank'], can)).toBeNull();
    expect(await firstOpenable(['x'], () => Promise.reject(new Error('no declarado')))).toBeNull();
  });
});

describe('compartir a rem en iOS (KIN-04)', () => {
  it('la ruta suelta de la extensión pasa a file://; Android queda igual', () => {
    expect(fileUri('/private/var/mobile/Containers/Shared/AppGroup/x/mi libro.epub', 'ios')).toBe(
      'file:///private/var/mobile/Containers/Shared/AppGroup/x/mi%20libro.epub',
    );
    expect(fileUri('file:///a/b.epub', 'ios')).toBe('file:///a/b.epub');
    expect(fileUri('/data/user/0/app.rem.personal/cache/b.epub', 'android')).toBe('/data/user/0/app.rem.personal/cache/b.epub');
  });
});
