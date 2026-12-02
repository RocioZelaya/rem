/** Health Connect solo existe en Android: en web todo responde "no disponible" o vacío */
import { t } from '@/i18n';

export type HcAccess = { accessType: 'read' | 'write'; recordType: string };
export type HcGranted = { accessType: string; recordType: string }[];
export type HcUnavailable = 'unavailable' | 'needs-update';
export const HC_REASONS = {
  get unavailable() {
    return t('cycle.hc.web.unavailable');
  },
  'needs-update': '',
  error: '',
};
export type TimeRange = { operator: 'between'; startTime: string; endTime: string };

export const can = (_g: HcGranted, _t: string, _a?: HcAccess['accessType']) => false;
export const hasHistory = (_g: HcGranted) => false;
export async function connect(_p: HcAccess[], _prompt: boolean): Promise<{ granted: HcGranted } | { reason: HcUnavailable }> {
  return { reason: 'unavailable' };
}
export const allTime = (): TimeRange => ({ operator: 'between', startTime: '', endTime: '' });
export const lastDays = (_d: number): TimeRange => allTime();
export async function readAll(_t: string, _r: TimeRange): Promise<Record<string, unknown>[]> {
  return [];
}
export async function aggregateGroupByPeriod(_r: unknown): Promise<{ result: Record<string, number>; startTime: string }[]> {
  return [];
}
export async function insertRecords(_r: unknown[]): Promise<string[]> {
  return [];
}
export async function deleteRecordsByUuids(_t: string, _ids: string[], _client: string[]) {}
export function openHealthConnectSettings() {}
