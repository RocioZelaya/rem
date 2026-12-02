import { daylightHours, exposureOf, facingFit, facingShift, nextWatering, seasonOf, windowTip } from '../plants/care';
import { searchSpecies, SPECIES } from '../plants/catalog';
import { plantStatus } from '../plants/status';

jest.mock('@/db', () => ({ getKvJson: jest.fn((_k: string, f: unknown) => f), setKv: jest.fn(), useQuery: jest.fn() }));
jest.mock('expo-location', () => ({}));

describe('estaciones y sol', () => {
  it('en el sur el verano es en enero', () => {
    expect(seasonOf('2026-01-15', true)).toBe('verano');
    expect(seasonOf('2026-07-15', true)).toBe('invierno');
    expect(seasonOf('2026-10-30', true)).toBe('primavera');
    expect(seasonOf('2026-10-30', false)).toBe('otono');
  });

  it('horas de luz en Buenos Aires', () => {
    expect(daylightHours(-34.6, '2026-12-21')).toBeGreaterThan(14);
    expect(daylightHours(-34.6, '2026-06-21')).toBeLessThan(10.2);
  });

  it('la ventana con sol en el sur es la del norte', () => {
    expect(windowTip({ sunHours: { min: 4, max: 8 } }, true)).toContain('norte');
    expect(windowTip({ sunHours: { min: 0, max: 1 } }, true)).toMatch(/^ventana al sur/);
  });
});

describe('riego', () => {
  const base = { last: '2026-10-20', every: 7, outdoor: false, weather: [], today: '2026-10-25' };

  it('último riego + días de la estación', () => {
    expect(nextWatering(base)).toMatchObject({ due: '2026-10-27', inDays: 2 });
  });

  it('con calor se adelanta un día', () => {
    expect(nextWatering({ ...base, weather: [{ date: '2026-10-24', tmax: 33, rain: 0 }] }).due).toBe('2026-10-26');
  });

  it('afuera, una lluvia fuerte cuenta como riego', () => {
    const r = nextWatering({ ...base, outdoor: true, weather: [{ date: '2026-10-23', tmax: 20, rain: 12 }] });
    expect(r).toMatchObject({ rained: '2026-10-23', due: '2026-10-30' });
  });

  it('adentro la lluvia no cuenta', () => {
    expect(nextWatering({ ...base, weather: [{ date: '2026-10-23', tmax: 20, rain: 12 }] }).due).toBe('2026-10-27');
  });

  it('una planta del catálogo usa los días de la estación actual', () => {
    const potus = SPECIES.find((s) => s.id === 'potus')!;
    const s = plantStatus(
      { id: 'a', species_id: 'potus', name: 'potus', outdoor: 0, water_days: null, created_at: 0, facing: null, last_watered: '2026-10-20' },
      '2026-10-25',
      true,
      [],
    );
    expect(s.every).toBe(potus.water.primavera);
  });
});

describe('orientación (PLA-06)', () => {
  const base = { last: '2026-10-20', every: 7, outdoor: false, weather: [], today: '2026-10-25' };

  it('en el sur el norte es el lado del sol; en el norte, el sur', () => {
    expect(exposureOf('N', true)).toBe('sunny');
    expect(exposureOf('NW', true)).toBe('sunny');
    expect(exposureOf('S', true)).toBe('shady');
    expect(exposureOf('E', true)).toBe('medium');
    expect(exposureOf('S', false)).toBe('sunny');
    expect(exposureOf('NE', false)).toBe('shady');
  });

  it('al sol se riega un día antes, a la sombra uno después, este/oeste igual', () => {
    expect(nextWatering({ ...base, shift: facingShift('N', true, 7) }).due).toBe('2026-10-26');
    expect(nextWatering({ ...base, shift: facingShift('S', true, 7) }).due).toBe('2026-10-28');
    expect(nextWatering({ ...base, shift: facingShift('E', true, 7) }).due).toBe('2026-10-27');
    expect(nextWatering({ ...base, shift: facingShift(null, true, 7) }).due).toBe('2026-10-27');
  });

  it('las que se riegan seguido no se adelantan, y nunca baja de un día', () => {
    expect(facingShift('N', true, 2)).toBe(0);
    expect(nextWatering({ ...base, every: 1, shift: -1 }).due).toBe('2026-10-21');
  });

  it('el sol de la orientación se suma al calor', () => {
    const r = nextWatering({ ...base, shift: -1, weather: [{ date: '2026-10-24', tmax: 33, rain: 0 }] });
    expect(r).toMatchObject({ due: '2026-10-25', hot: true, shift: -1 });
  });

  it('avisa si la ventana no le conviene', () => {
    expect(facingFit({ sunHours: { min: 4, max: 8 } }, 'S', true)).toMatch(/falta luz.*norte/);
    expect(facingFit({ sunHours: { min: 0, max: 1 } }, 'N', true)).toMatch(/mucho sol.*sur/);
    expect(facingFit({ sunHours: { min: 4, max: 8 } }, 'N', true)).toBeNull();
    expect(facingFit({ sunHours: { min: 1, max: 3 } }, 'S', true)).toBeNull();
  });

  it('la planta usa su orientación guardada', () => {
    const row = { id: 'a', species_id: null, name: 'x', outdoor: 0, water_days: 7, created_at: 0, facing: 'N', last_watered: '2026-10-20' };
    expect(plantStatus(row, '2026-10-25', true, [])).toMatchObject({ facing: 'N', shift: -1, due: '2026-10-26' });
    expect(plantStatus({ ...row, facing: 'raro' }, '2026-10-25', true, [])).toMatchObject({ facing: null, shift: 0 });
  });
});

describe('catálogo', () => {
  it('ids únicos y datos completos', () => {
    expect(new Set(SPECIES.map((s) => s.id)).size).toBe(SPECIES.length);
    for (const s of SPECIES) {
      expect(['safe', 'toxic']).toContain(s.cats);
      expect(Object.values(s.water).every((d) => d >= 1)).toBe(true);
    }
  });

  it('busca sin tildes y por otros nombres', () => {
    expect(searchSpecies('pothos').map((s) => s.id)).toContain('potus');
    expect(searchSpecies('LIRIO').length).toBeGreaterThan(0);
    expect(searchSpecies('calendula').map((s) => s.id)).toContain('calendula');
    expect(searchSpecies('valeriana').map((s) => s.id)).toContain('valeriana');
  });
});
