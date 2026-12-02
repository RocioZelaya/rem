/* PRO-10: núcleo de i18n (paridad es/en, interpolación, plurales, elección de idioma) */
import { dateLabel, weekLabel } from '@/lib/dates';
import { en } from '../en';
import { es } from '../es';
import { interpolate, lang, msg, setLang, t } from '../index';
import { pickLang } from '../locale';

/** Todas las rutas hoja de un objeto de textos, con el tipo de valor (string / plural / largo de lista) */
function leaves(o: unknown, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof o === 'string') return { [prefix]: 'string' };
  if (Array.isArray(o)) {
    out[prefix] = `list:${o.length}`;
    o.forEach((v, i) => Object.assign(out, leaves(v, `${prefix}[${i}]`)));
    return out;
  }
  for (const [k, v] of Object.entries(o as object)) Object.assign(out, leaves(v, prefix ? `${prefix}.${k}` : k));
  return out;
}

const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

function strings(o: unknown, prefix = '', out: Record<string, string> = {}) {
  if (typeof o === 'string') out[prefix] = o;
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) strings(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
}

afterEach(() => setLang('es'));

describe('i18n', () => {
  it('en tiene exactamente las mismas claves (y largos de listas) que es', () => {
    expect(leaves(en)).toEqual(leaves(es));
  });

  it('las variables {x} coinciden entre es y en', () => {
    const e = strings(es);
    const n = strings(en);
    const bad = Object.keys(e).filter((k) => placeholders(e[k]) !== placeholders(n[k] ?? ''));
    expect(bad).toEqual([]);
  });

  it('ningún texto en inglés quedó vacío (salvo los que también están vacíos en castellano)', () => {
    const e = strings(es);
    const empty = Object.entries(strings(en))
      .filter(([k, v]) => !v.trim() && e[k]?.trim())
      .map(([k]) => k);
    expect(empty).toEqual([]);
  });

  it('en los tests corre en castellano', () => {
    expect(lang()).toBe('es');
    expect(t('common.cancel')).toBe('cancelar');
  });

  it('cambia de idioma', () => {
    setLang('en');
    expect(t('common.cancel')).toBe('cancel');
    expect(msg()).toBe(en);
  });

  it('interpola y deja las variables que no vienen', () => {
    expect(interpolate('faltan {n} días para {x}', { n: 3 })).toBe('faltan 3 días para {x}');
    expect(interpolate('sin variables')).toBe('sin variables');
  });

  it('plurales simples con count', () => {
    const p = { one: '{count} nota', other: '{count} notas' };
    const tt = (count: number) => interpolate(Math.abs(count) === 1 ? p.one : p.other, { count });
    expect(tt(1)).toBe('1 nota');
    expect(tt(0)).toBe('0 notas');
    expect(tt(5)).toBe('5 notas');
    // por la API real, con un plural cualquiera del diccionario
    const firstPlural = Object.entries(leavesOfPlurals(es))[0];
    if (firstPlural) {
      const [key, v] = firstPlural;
      expect(t(key as never, { count: 1 })).toBe(interpolate(v.one, { count: 1 }));
      expect(t(key as never, { count: 2 })).toBe(interpolate(v.other, { count: 2 }));
    }
  });

  it('una clave que no existe devuelve la clave', () => {
    expect(t('nope.nada' as never)).toBe('nope.nada');
  });

  it('fechas en el idioma activo', () => {
    expect(dateLabel('2026-10-30')).toBe('vie 30 de oct');
    expect(weekLabel('2026-10-19')).toBe('19 – 25 oct');
    expect(weekLabel('2026-10-26')).toBe('26 oct – 1 nov');
    setLang('en');
    expect(dateLabel('2026-10-30')).toBe('Fri, Oct 30');
    expect(weekLabel('2026-10-19')).toBe('Oct 19 – 25');
    expect(weekLabel('2026-10-26')).toBe('Oct 26 – Nov 1');
  });

  it('elige el idioma por el del sistema: es* → es, el resto → en', () => {
    expect(pickLang([{ languageCode: 'es', languageTag: 'es-AR' }])).toBe('es');
    expect(pickLang([{ languageCode: 'es', languageTag: 'es-ES' }])).toBe('es');
    expect(pickLang([{ languageTag: 'es-419' }])).toBe('es');
    expect(pickLang([{ languageCode: 'en', languageTag: 'en-US' }])).toBe('en');
    expect(pickLang([{ languageCode: 'pt', languageTag: 'pt-BR' }, { languageCode: 'es' }])).toBe('en');
    expect(pickLang([{ languageCode: 'fr' }])).toBe('en');
    expect(pickLang([])).toBe('en');
  });
});

function leavesOfPlurals(o: unknown, prefix = '', out: Record<string, { one: string; other: string }> = {}) {
  if (o && typeof o === 'object' && !Array.isArray(o)) {
    const r = o as Record<string, unknown>;
    if (typeof r.one === 'string' && typeof r.other === 'string') out[prefix] = r as { one: string; other: string };
    else for (const [k, v] of Object.entries(r)) leavesOfPlurals(v, prefix ? `${prefix}.${k}` : k, out);
  }
  return out;
}
