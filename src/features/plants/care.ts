import { t } from '@/i18n';
import { addDaysKey, diffDays, fromKey } from '@/lib/dates';
import type { Season, Species } from './catalog';

/** Nombre de la estación en el idioma de la app */
export const seasonLabel = (s: Season) => t(`plants.season.${s}`);
export const SEASONS: Season[] = ['primavera', 'verano', 'otono', 'invierno'];

/** Estación (meteorológica) de un día: en el hemisferio sur el verano es dic–feb */
export function seasonOf(date: string, south: boolean): Season {
  const m = fromKey(date).getMonth(); // 0 = enero
  const north: Season = m === 11 || m <= 1 ? 'invierno' : m <= 4 ? 'primavera' : m <= 7 ? 'verano' : 'otono';
  if (!south) return north;
  return ({ invierno: 'verano', primavera: 'otono', verano: 'invierno', otono: 'primavera' } as const)[north];
}

/** Horas de luz del día según la latitud y la fecha (aproximación astronómica) */
export function daylightHours(lat: number, date: string): number {
  const d = fromKey(date);
  const n = diffDays(date, `${d.getFullYear()}-01-01`) + 1;
  const decl = (23.44 * Math.PI) / 180 * Math.sin((2 * Math.PI * (284 + n)) / 365);
  const x = -Math.tan((lat * Math.PI) / 180) * Math.tan(decl);
  if (x <= -1) return 24;
  if (x >= 1) return 0;
  return Math.round(((24 / Math.PI) * Math.acos(x)) * 10) / 10;
}

/**
 * Qué ventana le conviene según cuánto sol directo quiere. En el hemisferio sur el sol viene del norte
 * (en el norte, al revés).
 */
export function windowTip(s: Pick<Species, 'sunHours'>, south: boolean): string {
  const sunny = south ? t('plants.window.north') : t('plants.window.south');
  const shady = south ? t('plants.window.south') : t('plants.window.north');
  if (s.sunHours.min >= 3) return t('plants.window.sunny', { side: sunny });
  if (s.sunHours.max <= 1) return t('plants.window.shady', { shady, sunny });
  return t('plants.window.east');
}

/** Hacia dónde da la ventana (o el lugar, si está afuera) de la planta (PLA-06) */
export type Facing = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
export const FACINGS: Facing[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']; // i18n-ok (claves)
export const isFacing = (v: unknown): v is Facing => typeof v === 'string' && (FACINGS as string[]).includes(v);
/** "norte", "noreste"… */
export const facingLabel = (f: Facing) => t(`plants.facing.${f}`);

/** Cuánto sol recibe esa orientación: en el sur el sol viene del norte (en el norte, al revés); este y oeste, medio día */
export type Exposure = 'sunny' | 'medium' | 'shady';
export function exposureOf(facing: Facing, south: boolean): Exposure {
  const toSun = south ? 'N' : 'S';
  if (facing.includes(toSun)) return 'sunny';
  if (facing === 'E' || facing === 'W') return 'medium';
  return 'shady';
}

/**
 * ¿Le conviene esa ventana? Si quiere ≥3 h de sol y da a la sombra, le falta luz; si quiere ≤1 h y da al sol,
 * le sobra. Devuelve el aviso o null.
 */
export function facingFit(s: Pick<Species, 'sunHours'>, facing: Facing, south: boolean): string | null {
  const exp = exposureOf(facing, south);
  const sunny = south ? t('plants.window.north') : t('plants.window.south');
  const shady = south ? t('plants.window.south') : t('plants.window.north');
  if (s.sunHours.min >= 3 && exp === 'shady') return t('plants.facingFit.lacksLight', { sunny });
  if (s.sunHours.max <= 1 && exp === 'sunny') return t('plants.facingFit.tooSunny', { shady });
  return null;
}

/** Días que mueve el riego la orientación: al sol se seca antes (−1, solo si se riega cada ≥3 días), a la sombra después (+1) */
export function facingShift(facing: Facing | null, south: boolean, every: number): -1 | 0 | 1 {
  if (!facing) return 0;
  const exp = exposureOf(facing, south);
  if (exp === 'sunny') return every >= 3 ? -1 : 0;
  if (exp === 'shady') return 1;
  return 0;
}

export interface DayWeather {
  date: string;
  /** máxima en °C */
  tmax: number;
  /** lluvia en mm */
  rain: number;
}

/** Calor que adelanta un día el riego */
const HOT = 30;
/** Lluvia que cuenta como riego para las plantas de afuera */
const RAIN = 5;

/**
 * Próximo riego: último riego + días de la estación. Si desde entonces hay (o habrá) un día de calor, se adelanta
 * un día; para las de afuera, una lluvia fuerte cuenta como riego. `shift` es lo que mueve la orientación (facingShift).
 */
export function nextWatering(opts: { last: string; every: number; outdoor: boolean; weather: DayWeather[]; today: string; shift?: number }) {
  let last = opts.last;
  let rained: string | null = null;
  if (opts.outdoor)
    for (const w of opts.weather)
      if (w.date > last && w.date <= opts.today && w.rain >= RAIN) {
        last = w.date;
        rained = w.date;
      }
  // la orientación (PLA-06) mueve el intervalo; nunca a menos de un día
  const shift = opts.shift ?? 0;
  const every = Math.max(1, opts.every + shift);
  let due = addDaysKey(last, every);
  const hot = every > 1 && opts.weather.some((w) => w.date > last && w.date <= due && w.tmax >= HOT);
  if (hot) due = addDaysKey(due, -1);
  return { due, rained, hot, shift: every - opts.every, inDays: diffDays(due, opts.today) };
}
