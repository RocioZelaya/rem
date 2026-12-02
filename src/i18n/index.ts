/* Textos de rem (PRO-10): todo texto visible pasa por acá, en castellano (es) e inglés (en).
   El idioma se elige una vez al arrancar según el sistema; funciona igual fuera de React
   (avisos, tarea de fondo, headless JS) porque es un módulo común. */
import { enUS, es as esDate } from 'date-fns/locale';
import { en } from './en';
import { es, type Messages } from './es';
import { detectLang, type Lang } from './locale';
import type { Params, Paths, Plural } from './types';

export type { Lang } from './locale';
export type { Messages } from './es';
export type MsgKey = Paths<typeof es>;

let current: Lang = detectLang();

/** Idioma activo de la app */
export const lang = (): Lang => current;
/** Solo para tests */
export const setLang = (l: Lang) => {
  current = l;
};

const dicts: Record<Lang, Messages> = { es, en };

/** Todos los textos del idioma activo (para listas: quests, nombres de fases, etc.) */
export const msg = (): Messages => dicts[current];

function lookup(d: unknown, key: string): unknown {
  let v: unknown = d;
  for (const part of key.split('.')) {
    if (v == null || typeof v !== 'object') return undefined;
    v = (v as Record<string, unknown>)[part];
  }
  return v;
}

/** Reemplaza {nombre} por params.nombre; deja la llave si no viene */
export function interpolate(s: string, params?: Params): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

const isPlural = (v: unknown): v is Plural =>
  !!v && typeof v === 'object' && typeof (v as Plural).one === 'string' && typeof (v as Plural).other === 'string';

/** Texto traducido. Plurales: pasá `count` en params ({ one, other }). */
export function t(key: MsgKey, params?: Params): string {
  let v = lookup(dicts[current], key);
  if (v === undefined) v = lookup(es, key);
  let s: string;
  if (typeof v === 'string') s = v;
  else if (isPlural(v)) s = Math.abs(Number(params?.count ?? 0)) === 1 ? v.one : v.other;
  else s = key;
  return interpolate(s, params);
}

/** Locale de date-fns del idioma activo */
export const dateLocale = () => (current === 'es' ? esDate : enUS);

/** Locale para Intl / toLocaleString */
export const numberLocale = () => (current === 'es' ? 'es-AR' : 'en-US');

/** Separador decimal del idioma: "1,5" en castellano, "1.5" en inglés */
export const decimal = (n: number, digits: number) => {
  const s = n.toFixed(digits);
  return current === 'es' ? s.replace('.', ',') : s;
};

/** Entero con separador de miles del idioma: "12.300" / "12,300" */
export const thousands = (n: number) =>
  Math.trunc(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, current === 'es' ? '.' : ',');
