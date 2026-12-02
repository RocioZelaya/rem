import { msg } from '@/i18n';
import type { HEALTH as Android } from './copy';

/** Textos de salud en iOS: todo pasa por Apple Salud (Flo y el Apple Watch escriben ahí; Fitbit no) */
export const HEALTH: typeof Android = {
  get name() {
    return msg().cycle.health.ios.name;
  },
  hasPeriodRecords: false,
  get cycle() {
    return msg().cycle.health.ios.cycle;
  },
  get body() {
    return msg().cycle.health.ios.body;
  },
};
