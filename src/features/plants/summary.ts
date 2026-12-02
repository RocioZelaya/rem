import { t } from '@/i18n';

/** "hoy", "mañana", "en 3 días", "hace 2 días" */
export function whenLabel(inDays: number) {
  if (inDays === 0) return t('plants.when.today');
  if (inDays === 1) return t('plants.when.tomorrow');
  if (inDays > 1) return t('plants.when.inDays', { days: inDays });
  if (inDays === -1) return t('plants.when.yesterday');
  return t('plants.when.daysAgo', { days: -inDays });
}

/** Resumen del encabezado de la sección plantas: "2 para regar hoy" / "próximo riego mañana" (PLA-01) */
export function plantsSummary(inDays: number[]): string {
  if (inDays.length === 0) return '';
  const due = inDays.filter((d) => d <= 0).length;
  if (due) return t('plants.summary.dueToday', { count: due });
  return t('plants.summary.next', { when: whenLabel(Math.min(...inDays)) });
}
