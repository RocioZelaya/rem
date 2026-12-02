import { describe as describeRule, occurrences, occursOn, type Rule } from '@/lib/recurrence';
import { mergeOrder } from '@/lib/order';
import { categories, filterRecipes } from '../recipes/filter';

const weekly = (weekdays: number[], interval = 1): Rule => ({ freq: 'weekly', interval, weekdays });

describe('recurrence', () => {
  it('no se repite: solo el día de inicio', () => {
    expect(occurrences({ freq: 'none', interval: 1 }, '2026-10-24', '2026-10-01', '2026-10-31')).toEqual(['2026-10-24']);
  });

  it('diaria cada 2 días', () => {
    expect(occurrences({ freq: 'daily', interval: 2 }, '2026-10-24', '2026-10-24', '2026-10-30')).toEqual([
      '2026-10-24',
      '2026-10-26',
      '2026-10-28',
      '2026-10-30',
    ]);
  });

  it('semanal lunes, miércoles y viernes', () => {
    // 2026-10-26 es lunes
    expect(occurrences(weekly([0, 2, 4]), '2026-10-26', '2026-10-26', '2026-11-01')).toEqual(['2026-10-26', '2026-10-28', '2026-10-30']);
  });

  it('semanal cada 2 semanas salta la semana del medio', () => {
    const r = weekly([0], 2);
    expect(occursOn(r, '2026-10-26', '2026-11-02')).toBe(false);
    expect(occursOn(r, '2026-10-26', '2026-11-09')).toBe(true);
  });

  it('semanal sin días usa el día del inicio', () => {
    expect(occursOn({ freq: 'weekly', interval: 1 }, '2026-10-24', '2026-10-31')).toBe(true);
    expect(occursOn({ freq: 'weekly', interval: 1 }, '2026-10-24', '2026-10-30')).toBe(false);
  });

  it('mensual el 31 cae el último día en meses cortos', () => {
    const r: Rule = { freq: 'monthly', interval: 1 };
    expect(occursOn(r, '2026-01-31', '2026-02-28')).toBe(true);
    expect(occursOn(r, '2026-01-31', '2026-04-30')).toBe(true);
    expect(occursOn(r, '2026-01-31', '2026-05-31')).toBe(true);
    expect(occursOn(r, '2026-01-31', '2026-05-30')).toBe(false);
  });

  it('anual', () => {
    expect(occursOn({ freq: 'yearly', interval: 1 }, '2026-03-15', '2027-03-15')).toBe(true);
    expect(occursOn({ freq: 'yearly', interval: 1 }, '2026-03-15', '2027-03-16')).toBe(false);
  });

  it('respeta until y fechas excluidas', () => {
    const r: Rule = { freq: 'daily', interval: 1, until: '2026-10-27' };
    expect(occurrences(r, '2026-10-24', '2026-10-01', '2026-10-31', ['2026-10-25'])).toEqual(['2026-10-24', '2026-10-26', '2026-10-27']);
  });

  it('describe en castellano', () => {
    expect(describeRule(weekly([2, 0]), '2026-10-26')).toBe('todas las semanas: lunes y miércoles');
    expect(describeRule({ freq: 'monthly', interval: 2 }, '2026-10-05')).toBe('cada 2 meses, el día 5');
  });
});

describe('filterRecipes', () => {
  const list = [
    { title: 'a', ingredients: ['zucchini', 'champiñones', 'ajo', 'garbanzos'], favorite: false, category: 'Tartas' },
    { title: 'b', ingredients: ['zucchini crudo en láminas', 'menta', 'limón', 'feta'], favorite: true, category: 'Ensaladas' },
    { title: 'c', ingredients: ['berenjena', 'morrón rojo', 'garbanzos'], favorite: false, category: 'Desayunos' },
    { title: 'd', ingredients: ['pan'], favorite: true, category: 'Picadas' },
  ];

  it('coincidencia parcial sin tildes', () => {
    expect(filterRecipes(list, { query: 'champinones' }).map((r) => r.title)).toEqual(['a']);
    expect(filterRecipes(list, { query: 'LIMON' }).map((r) => r.title)).toEqual(['b']);
  });

  it('combina ingredientes elegidos, búsqueda y favoritas', () => {
    expect(filterRecipes(list, { selected: ['garbanzos'] }).map((r) => r.title)).toEqual(['a', 'c']);
    expect(filterRecipes(list, { selected: ['zucchini'], query: 'ajo' }).map((r) => r.title)).toEqual(['a']);
    expect(filterRecipes(list, { selected: ['zucchini'], onlyFavorites: true }).map((r) => r.title)).toEqual(['b']);
  });

  it('filtra por tipo de comida junto con búsqueda y favoritas', () => {
    expect(filterRecipes(list, { category: 'Tartas' }).map((r) => r.title)).toEqual(['a']);
    expect(filterRecipes(list, { category: 'Tartas', query: 'menta' })).toEqual([]);
    expect(filterRecipes(list, { onlyFavorites: true, category: null }).map((r) => r.title)).toEqual(['b', 'd']);
  });

  it('tipos de comida en el orden del recetario, los nuevos al final', () => {
    expect(categories(list)).toEqual(['Desayunos', 'Tartas', 'Ensaladas', 'Picadas']);
  });
});

describe('mergeOrder', () => {
  it('reordena solo los visibles y deja el resto en su lugar', () => {
    expect(mergeOrder(['a', 'b', 'c', 'd'], ['d', 'b'])).toEqual(['a', 'd', 'c', 'b']);
  });
});

describe('describe con fecha de fin', () => {
  it('muestra el fin igual que el chip "hasta"', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { describe: describeRule } = require('../../lib/recurrence');
    expect(describeRule({ freq: 'daily', interval: 1, until: '2026-11-20' }, '2026-10-30')).toBe('todos los días, hasta el vie 20 de nov');
  });
});
