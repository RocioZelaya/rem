import { msg } from '@/i18n';

/**
 * Textos de la integración de salud que cambian por plataforma: en Android, Health Connect (Flo y Fitbit escriben ahí);
 * en iOS (`copy.ios.ts`), Apple Salud. Las dos versiones tienen la misma forma. Los textos están en el i18n
 * (`cycle.health.android` / `cycle.health.ios`) y se leen al usarlos.
 */
export const HEALTH = {
  /** el nombre del lugar de donde se leen los datos */
  name: 'Health Connect' as string,
  /** HealthKit no tiene "períodos": en iOS el diagnóstico no los lista (son días de flujo) */
  hasPeriodRecords: true,
  get cycle() {
    return msg().cycle.health.android.cycle;
  },
  get body() {
    return msg().cycle.health.android.body;
  },
};
