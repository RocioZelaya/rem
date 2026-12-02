import type { SplitKind } from '@/db/girlmath';
import { splitEqual, splitPercent } from '@/features/girlmath/balances';

const cents = (n: number) => Math.round(n * 100);

/**
 * Las partes del gasto del grupo que anota un fijo al pagarlo (GM-15), con la división guardada en el fijo:
 * - sin división (fijos de antes) o con gente que ya no está en el grupo: entre los miembros que quedan;
 * - iguales: entre los elegidos; %: `splitPercent`;
 * - montos: tal cual si se pagó el monto del fijo; si se pagó otro (cambió el precio), en la misma proporción.
 */
export function fixedShares(
  kind: SplitKind,
  split: Record<string, number> | null,
  members: string[],
  total: number,
): { person_id: string; amount: number }[] {
  const chosen = split ? Object.keys(split).filter((p) => members.includes(p)) : [];
  if (!chosen.length) return splitEqual(total, members);
  if (kind === 'equal') return splitEqual(total, chosen);
  const weights = Object.fromEntries(chosen.map((p) => [p, split![p]]));
  if (kind === 'exact') {
    const sum = chosen.reduce((a, p) => a + weights[p], 0);
    if (cents(sum) === cents(total)) return chosen.map((p) => ({ person_id: p, amount: weights[p] }));
  }
  const shares = splitPercent(total, weights);
  return shares.length ? shares : splitEqual(total, chosen);
}
