import { dayKey } from '@/lib/dates';
import { all, first, restore, run, snapshot, tx } from './index';
import { expenses, groups, ME, type SplitKind } from './girlmath';
import { newId } from '@/lib/random';
import { fixedShares } from '@/features/fixed/split';
import { currentPeriod, isFreq, lastPayment, type Freq } from '@/features/fixed/period';

export interface Fixed {
  id: string;
  name: string;
  /** 0 en los de monto variable (GM-11): el monto se pide al pagarlo */
  amount: number;
  freq: Freq;
  variable: boolean;
  alias: string | null;
  pay_app: string | null;
  group_id: string | null;
  /** cómo se divide el gasto del grupo al pagarlo (GM-15); `split` null = todos iguales */
  split_kind: SplitKind;
  split: Record<string, number> | null;
  created_at: number;
}
export interface FixedPayment {
  fixed_id: string;
  /** clave del período (ver features/fixed/period): 'YYYY-MM' o, los semanales, el lunes 'YYYY-MM-DD' */
  period: string;
  paid_on: string;
  amount: number;
  /** gasto del grupo que se anotó al pagar (para deshacerlo junto) */
  expense_id: string | null;
}

type Row = Omit<Fixed, 'freq' | 'variable' | 'split_kind' | 'split'> & { freq: string; variable: number; split_kind: string | null; split: string | null };
const KINDS: SplitKind[] = ['equal', 'exact', 'percent'];
function parseSplit(s: string | null): Record<string, number> | null {
  try {
    const v = s ? JSON.parse(s) : null;
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}
const fromRow = (r: Row | null): Fixed | null =>
  r && {
    ...r,
    freq: isFreq(r.freq) ? r.freq : 'monthly',
    variable: !!r.variable,
    split_kind: KINDS.includes(r.split_kind as SplitKind) ? (r.split_kind as SplitKind) : 'equal',
    split: parseSplit(r.split),
  };

export const fixed = {
  list: () => all<Row>('SELECT * FROM fixed_expenses ORDER BY created_at').map((r) => fromRow(r)!),
  get: (id: string) => fromRow(first<Row>('SELECT * FROM fixed_expenses WHERE id = ?', [id])),
  save(f: Omit<Fixed, 'id' | 'created_at' | 'split_kind' | 'split'> & { id?: string; split_kind?: SplitKind; split?: Record<string, number> | null }): string {
    const id = f.id ?? newId();
    const amount = f.variable ? 0 : f.amount;
    // sin grupo no hay división; un variable no puede dividirse por montos (GM-11/15)
    const kind: SplitKind = !f.group_id || (f.variable && f.split_kind === 'exact') ? 'equal' : (f.split_kind ?? 'equal');
    const split = f.group_id && f.split ? JSON.stringify(f.split) : null;
    if (f.id) {
      const before = fixed.get(f.id);
      run('UPDATE fixed_expenses SET name=?, amount=?, freq=?, variable=?, alias=?, pay_app=?, group_id=?, split_kind=?, split=? WHERE id=?', [
        f.name, amount, f.freq, f.variable ? 1 : 0, f.alias, f.pay_app, f.group_id, kind, split, id,
      ]);
      // al cambiar la frecuencia, el último pago pasa a la clave del período nuevo en el que cae (si no, figuraba sin pagar)
      if (before && before.freq !== f.freq) {
        const last = lastPayment(all<FixedPayment>('SELECT * FROM fixed_payments WHERE fixed_id = ?', [id]));
        if (last) {
          const key = currentPeriod(f.freq, dayKey(new Date(before.created_at)), last.paid_on).key;
          if (key !== last.period && !fixed.paymentOf(id, key))
            run('UPDATE fixed_payments SET period = ? WHERE fixed_id = ? AND period = ?', [key, id, last.period]);
        }
      }
    } else
      run('INSERT INTO fixed_expenses (id, name, amount, freq, variable, alias, pay_app, group_id, split_kind, split, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
        id, f.name, amount, f.freq, f.variable ? 1 : 0, f.alias, f.pay_app, f.group_id, kind, split, Date.now(),
      ]);
    return id;
  },
  /** Borra el fijo y su historial de pagos (los gastos del grupo quedan: ya son gastos); devuelve cómo deshacerlo */
  remove(id: string): () => void {
    const snaps = [snapshot('fixed_expenses', 'id = ?', [id]), snapshot('fixed_payments', 'fixed_id = ?', [id])];
    tx(() => {
      run('DELETE FROM fixed_payments WHERE fixed_id = ?', [id]);
      run('DELETE FROM fixed_expenses WHERE id = ?', [id]);
    });
    return () => restore(snaps);
  },
  /** El pago de un período, si lo hay */
  paymentOf: (id: string, period: string) => first<FixedPayment>('SELECT * FROM fixed_payments WHERE fixed_id = ? AND period = ?', [id, period]),
  /** Lo que se pagó la última vez (para los de monto variable), o null si nunca se pagó */
  lastAmount: (id: string): number | null => lastPayment(all<FixedPayment>('SELECT * FROM fixed_payments WHERE fixed_id = ?', [id]))?.amount ?? null,
  /** Todos los pagos, por id de fijo y período */
  allPayments(): Map<string, Map<string, FixedPayment>> {
    const out = new Map<string, Map<string, FixedPayment>>();
    for (const p of all<FixedPayment>('SELECT * FROM fixed_payments')) {
      if (!out.has(p.fixed_id)) out.set(p.fixed_id, new Map());
      out.get(p.fixed_id)!.set(p.period, p);
    }
    return out;
  },
  /**
   * Marca el período como pagado, por `amount` (si no se pasa, el monto del fijo). Si el fijo tiene grupo,
   * anota un gasto del grupo pagado por mí, con la división del fijo (GM-15). Devuelve cómo deshacerlo (saca el pago y ese gasto).
   */
  markPaid(id: string, period: string, paidOn: string, amount?: number): () => void {
    const f = fixed.get(id);
    if (!f || fixed.paymentOf(id, period)) return () => {};
    const total = amount ?? f.amount;
    const members = f.group_id && groups.get(f.group_id) ? groups.members(f.group_id).map((m) => m.id) : [];
    // expenses.save ya abre su propia transacción (expo-sqlite no las anida)
    const expenseId =
      members.length && total > 0
        ? expenses.save({
            group_id: f.group_id!, title: f.name, amount: total, paid_by: ME, date: paidOn, split_kind: f.split ? f.split_kind : 'equal',
            shares: fixedShares(f.split_kind, f.split, members, total),
          })
        : null;
    run('INSERT INTO fixed_payments (fixed_id, period, paid_on, amount, expense_id) VALUES (?,?,?,?,?)', [id, period, paidOn, total, expenseId]);
    return () => fixed.unpay(id, period);
  },
  /** Vuelve el período a "sin pagar" (y borra el gasto que había anotado); devuelve cómo deshacerlo */
  unpay(id: string, period: string): () => void {
    const p = fixed.paymentOf(id, period);
    if (!p) return () => {};
    const snaps = [
      snapshot('fixed_payments', 'fixed_id = ? AND period = ?', [id, period]),
      snapshot('expenses', 'id = ?', [p.expense_id]),
      snapshot('expense_shares', 'expense_id = ?', [p.expense_id]),
    ];
    tx(() => {
      if (p.expense_id) {
        run('DELETE FROM expense_shares WHERE expense_id = ?', [p.expense_id]);
        run('DELETE FROM expenses WHERE id = ?', [p.expense_id]);
      }
      run('DELETE FROM fixed_payments WHERE fixed_id = ? AND period = ?', [id, period]);
    });
    return () => restore(snaps);
  },
};
