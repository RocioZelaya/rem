import { msg } from '@/i18n';

/** Fase lunar aproximada a partir de una luna nueva conocida (6 ene 2000 18:14 UTC) */
export const SYNODIC = 29.530588853;
const EPOCH = Date.UTC(2000, 0, 6, 18, 14);

export interface MoonInfo {
  /** Edad en días desde la última luna nueva (0..29.53) */
  age: number;
  /** Fracción iluminada 0..1 */
  illumination: number;
  waxing: boolean;
  name: string;
}

export function moonInfo(date: Date): MoonInfo {
  const days = (date.getTime() - EPOCH) / 86400000;
  const age = ((days % SYNODIC) + SYNODIC) % SYNODIC;
  const illumination = (1 - Math.cos((2 * Math.PI * age) / SYNODIC)) / 2;
  const idx = Math.floor(((age / SYNODIC) * 8 + 0.5) % 8);
  return { age, illumination, waxing: age < SYNODIC / 2, name: msg().cycle.moon.names[idx] };
}
