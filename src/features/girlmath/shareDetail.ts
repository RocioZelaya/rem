/**
 * "quién me debe" para copiar como imagen (GM-17), sin React: se prueba en jest.
 * Por cada persona que me tiene que pagar (la transferencia simplificada, como en "quién le debe a quién"),
 * de dónde sale el monto: los gastos y pagos entre ella y yo, y si la cuenta simplificada no da igual
 * a lo que hay entre nosotras dos, la diferencia como "cuentas cruzadas con otros del grupo".
 */
import type { ExpenseLike, Transfer } from './balances';

/** = `ME` de db/girlmath (acá sin importar la base, para que sea lógica pura) */
const ME = 'me';

/** Cuántas líneas de detalle por persona, como mucho (el resto: "y N más") */
export const MAX_LINES = 8;

export type ShareLine =
  /** un gasto: pagué yo y tiene parte (positivo) o pagó ella y tengo parte (negativo) */
  | { kind: 'expense'; date: string; title: string; amount: number }
  /** un pago entre las dos: me pagó (negativo) o le pagué (positivo) */
  | { kind: 'payment'; date: string; toMe: boolean; amount: number };

export interface ShareEntry {
  person: string;
  /** lo que me tiene que pagar (la transferencia simplificada) */
  amount: number;
  /** las más nuevas primero, hasta MAX_LINES */
  lines: ShareLine[];
  /** cuántas líneas quedaron afuera */
  more: number;
  /** la diferencia entre lo simplificado y lo que hay entre las dos (0 si da igual) */
  crossed: number;
}

export interface ShareDetail {
  entries: ShareEntry[];
  total: number;
}

const cents = (n: number) => Math.round(n * 100);

/** Las líneas entre `person` y yo, con su signo (positivo = suma a lo que me debe) */
export function linesBetween(
  person: string,
  expenses: (ExpenseLike & { date: string; title: string })[],
  settlements: { from_id: string; to_id: string; amount: number; date: string }[],
): ShareLine[] {
  const out: ShareLine[] = [];
  for (const e of expenses) {
    if (e.paid_by === ME) {
      const part = e.shares.find((s) => s.person_id === person)?.amount ?? 0;
      if (cents(part)) out.push({ kind: 'expense', date: e.date, title: e.title, amount: part });
    } else if (e.paid_by === person) {
      const part = e.shares.find((s) => s.person_id === ME)?.amount ?? 0;
      if (cents(part)) out.push({ kind: 'expense', date: e.date, title: e.title, amount: -part });
    }
  }
  for (const s of settlements) {
    if (s.from_id === person && s.to_id === ME) out.push({ kind: 'payment', date: s.date, toMe: true, amount: -s.amount });
    else if (s.from_id === ME && s.to_id === person) out.push({ kind: 'payment', date: s.date, toMe: false, amount: s.amount });
  }
  // estable: a igual fecha queda el orden de entrada
  return out.map((l, i) => ({ l, i })).sort((a, b) => (a.l.date < b.l.date ? 1 : a.l.date > b.l.date ? -1 : a.i - b.i)).map(({ l }) => l);
}

export function shareDetail(
  transfers: Transfer[],
  expenses: (ExpenseLike & { date: string; title: string })[],
  settlements: { from_id: string; to_id: string; amount: number; date: string }[],
): ShareDetail {
  const entries = transfers
    .filter((tr) => tr.to === ME && tr.from !== ME)
    .map((tr): ShareEntry => {
      const all = linesBetween(tr.from, expenses, settlements);
      const pairwise = all.reduce((s, l) => s + cents(l.amount), 0);
      return {
        person: tr.from,
        amount: tr.amount,
        lines: all.slice(0, MAX_LINES),
        more: Math.max(0, all.length - MAX_LINES),
        crossed: (cents(tr.amount) - pairwise) / 100,
      };
    })
    .sort((a, b) => b.amount - a.amount);
  return { entries, total: entries.reduce((s, e) => s + cents(e.amount), 0) / 100 };
}
