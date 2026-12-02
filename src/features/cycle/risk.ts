import { t } from '@/i18n';
import type { PregnancyRisk } from './predict';
import { ALTER, bitsToKeys, chipLabel } from './symptoms';

/** Aviso de embarazo (FAS-16), legible: chance alta, test sugerido y alteraciones que pueden influir en el atraso */
export function riskLines(risk: PregnancyRisk | null): string[] {
  if (!risk) return [];
  const out: string[] = [];
  if (risk.high) out.push(t('cycle.risk.high'));
  if (risk.suggestTest) out.push(t('cycle.risk.suggestTest'));
  if (risk.influences) out.push(t('cycle.risk.influences', { list: bitsToKeys(ALTER, risk.influences).map(chipLabel).join(', ') }));
  return out;
}
