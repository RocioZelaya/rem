import { balancesOf, money, parseMoney, simplify, splitEqual, splitPercent } from '../girlmath/balances';
import { questIndexFor, questStreak } from '../quest/quest';
import { dueItems } from '@/db/daily';
import { weekDays, weekLabel, weekStartKey } from '@/lib/dates';
import { normalizePrefs } from '../nav/tabs';
import { routeFor } from '../notify/plan';
import { plantsSummary } from '../plants/summary';
import type { ItemRow } from '@/db/types';

jest.mock('@/db', () => ({
  getKv: () => null,
  setKv: () => {},
  getKvJson: (_: string, f: unknown) => f,
  useQuery: (fn: () => unknown) => fn(),
  all: () => [],
  first: () => null,
  run: () => {},
  tx: (fn: () => void) => fn(),
}));

describe('girl math', () => {
  it('saldos y simplificación', () => {
    const b = balancesOf([
      { paid_by: 'me', amount: 3000, shares: splitEqual(3000, ['me', 'juli', 'marti']) },
      { paid_by: 'juli', amount: 1500, shares: splitEqual(1500, ['me', 'juli', 'marti']) },
    ]);
    expect(b).toEqual({ me: 1500, juli: 0, marti: -1500 });
    expect(simplify(b)).toEqual([{ from: 'marti', to: 'me', amount: 1500 }]);
  });

  it('saldar deja todo en cero', () => {
    const b = balancesOf(
      [{ paid_by: 'me', amount: 100, shares: splitEqual(100, ['me', 'sofi']) }],
      [{ from_id: 'sofi', to_id: 'me', amount: 50 }],
    );
    expect(simplify(b)).toEqual([]);
  });

  it('reparte centavos y porcentajes sin perder plata', () => {
    expect(splitEqual(100, ['a', 'b', 'c']).map((s) => s.amount)).toEqual([33.34, 33.33, 33.33]);
    const p = splitPercent(1000, { a: 70, b: 30 });
    expect(p).toEqual([
      { person_id: 'a', amount: 700 },
      { person_id: 'b', amount: 300 },
    ]);
  });

  it('formatea e interpreta montos argentinos', () => {
    expect(money(12300)).toBe('$12.300');
    expect(money(12300.5)).toBe('$12.300,50');
    expect(parseMoney('12.300,50')).toBe(12300.5);
    expect(parseMoney('12300')).toBe(12300);
    expect(parseMoney('12.300')).toBe(12300);
    expect(parseMoney('abc')).toBeNull();
  });
});

describe('quest del día', () => {
  it('es la misma todo el día y cambia con "otra"', () => {
    expect(questIndexFor('2026-10-25', 0, 60)).toBe(questIndexFor('2026-10-25', 0, 60));
    const set = new Set(Array.from({ length: 6 }, (_, i) => questIndexFor('2026-10-25', i, 60)));
    expect(set.size).toBeGreaterThan(1);
  });

  it('cuenta la racha', () => {
    expect(questStreak('2026-10-25', new Set(['2026-10-25', '2026-10-24', '2026-10-22']))).toBe(2);
    expect(questStreak('2026-10-25', new Set(['2026-10-24', '2026-10-23']))).toBe(2);
    expect(questStreak('2026-10-25', new Set())).toBe(0);
  });
});

describe('recurrencia por ítem', () => {
  const item = (id: string, rule: string | null): ItemRow => ({
    id,
    note_id: 'n',
    text: id,
    done: 0,
    sort: 0,
    rule,
    rule_start: '2026-10-26',
  });
  it('cada ítem sigue su regla y los demás heredan la de la lista', () => {
    const note = { rule: null, rule_start: '2026-10-26' };
    const items = [item('diario', null), item('lunes', JSON.stringify({ freq: 'weekly', interval: 1, weekdays: [0] }))];
    expect(dueItems(note, items, '2026-10-26').map((i) => i.id)).toEqual(['diario', 'lunes']);
    expect(dueItems(note, items, '2026-10-27').map((i) => i.id)).toEqual(['diario']);
  });

  it('un ítem con fecha de inicio no aparece antes de esa fecha', () => {
    const note = { rule: null, rule_start: '2026-10-26' };
    const later = { ...item('desde', JSON.stringify({ freq: 'weekly', interval: 1, weekdays: [0] })), rule_start: '2026-11-02' };
    expect(dueItems(note, [later], '2026-10-26')).toEqual([]);
    expect(dueItems(note, [later], '2026-11-02').map((i) => i.id)).toEqual(['desde']);
  });
});

describe('agenda semanal', () => {
  it('arranca el lunes y muestra 7 días', () => {
    expect(weekStartKey('2026-10-25')).toBe('2026-10-19');
    expect(weekStartKey('2026-10-19')).toBe('2026-10-19');
    expect(weekDays('2026-10-19')).toHaveLength(7);
    expect(weekLabel('2026-10-19')).toBe('19 – 25 oct');
    expect(weekLabel('2026-10-26')).toBe('26 oct – 1 nov');
  });
});

describe('secciones del nav bar', () => {
  it('la agenda siempre está y se suman secciones nuevas, visibles', () => {
    const p = normalizePrefs({ order: ['notas', 'fases'], visible: ['notas'] });
    expect(p.order[0]).toBe('index');
    expect(p.order).toContain('girl-math');
    // fases estaba guardada y oculta: sigue oculta; las que no estaban en el orden son nuevas y se ven
    expect(p.visible).not.toContain('fases');
    expect(p.visible).toEqual(expect.arrayContaining(['index', 'notas', 'kindle']));
  });

  it('gains ya no es sección: las preferencias viejas la descartan (vive en fases)', () => {
    const p = normalizePrefs({ order: ['index', 'gains', 'fases'], visible: ['index', 'gains', 'fases'] });
    expect(p.order).not.toContain('gains');
    expect(p.visible).not.toContain('gains');
    expect(p.visible).toContain('fases');
  });

  it('plantas ya no es sección: las preferencias viejas la descartan (vive en la agenda)', () => {
    const p = normalizePrefs({ order: ['index', 'plantas', 'notas'], visible: ['index', 'plantas', 'notas'] });
    expect(p.order).not.toContain('plantas');
    expect(p.visible).not.toContain('plantas');
    expect(p.visible).toContain('notas');
    expect(normalizePrefs(null).order).toHaveLength(6);
  });
});

describe('plantas en la agenda', () => {
  it('resume cuántas toca regar hoy o cuándo es el próximo riego', () => {
    expect(plantsSummary([])).toBe('');
    expect(plantsSummary([-1, 0, 3])).toBe('2 para regar hoy');
    expect(plantsSummary([0])).toBe('1 para regar hoy');
    expect(plantsSummary([4, 1])).toBe('próximo riego mañana');
    expect(plantsSummary([3, 5])).toBe('próximo riego en 3 días');
  });

  it('un aviso de riego viejo (/plantas) abre la agenda; el resto sigue igual', () => {
    expect(routeFor('/plantas')).toBe('/');
    expect(routeFor('/fases')).toBe('/fases');
    expect(routeFor('/ig-chat?id=1&name=a')).toBe('/ig-chat?id=1&name=a');
  });
});

describe('diagnóstico de Health Connect', () => {
  const { countOrigins, diagnose, FLO_PACKAGE } = jest.requireActual(
    '../cycle/healthConnect.types',
  ) as typeof import('../cycle/healthConnect.types');

  it('cuenta registros por app', () => {
    expect(countOrigins([{ metadata: { dataOrigin: 'a' } }, { metadata: { dataOrigin: 'a' } }, {}])).toEqual({ a: 2, desconocida: 1 });
  });

  it('distingue si Flo manda reglas, otros datos o nada', () => {
    const none = diagnose([{ type: 'MenstruationFlow', count: 0, origins: {} }], false);
    expect(none).toMatchObject({ fromFlo: false, floPeriods: false, history: false });
    const other = diagnose([{ type: 'CervicalMucus', count: 2, origins: { [FLO_PACKAGE]: 2 } }], true);
    expect(other).toMatchObject({ fromFlo: true, floPeriods: false });
    const flo = diagnose([{ type: 'MenstruationFlow', count: 5, origins: { [FLO_PACKAGE]: 5 } }], true);
    expect(flo.floPeriods).toBe(true);
  });
});
