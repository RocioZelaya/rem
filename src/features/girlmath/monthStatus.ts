/**
 * Estado de cada mes para una persona (GM-06): cuánto de lo de ese mes sigue sin saldar.
 * Por grupo, el neto del mes (pagado − su parte) se va cancelando FIFO con los meses de
 * signo contrario y con los pagos, en orden de fecha. Todo en centavos.
 */
import { t } from '@/i18n';

export interface MonthExpense {
  group_id: string | null;
  date: string;
  amount: number;
  paid_by: string;
  shares: { person_id: string; amount: number }[];
}

export interface MonthSettlement {
  group_id: string;
  date: string;
  from_id: string;
  to_id: string;
  amount: number;
}

const cents = (n: number) => Math.round(n * 100);

/** Parte de una persona en un gasto (null si no participa) */
export function shareOf(e: { shares: { person_id: string; amount: number }[] }, personId: string): number | null {
  const s = e.shares.find((x) => x.person_id === personId);
  return s ? s.amount : null;
}

/** Lo que queda sin cancelar de un mes, sumando grupos: lo que debe y lo que le deben, por separado */
export interface MonthState {
  owes: number;
  owed: number;
}

/** 'YYYY-MM' → lo que queda sin cancelar de ese mes (solo los meses con algo pendiente) */
export function monthStatus(expenses: MonthExpense[], settlements: MonthSettlement[], personId: string): Record<string, MonthState> {
  type Ev = { at: string; month: string; c: number };
  const byGroup = new Map<string, Ev[]>();
  const push = (g: string, ev: Ev) => byGroup.set(g, [...(byGroup.get(g) ?? []), ev]);

  // neto del mes por grupo; el mes va al principio de ese mes (antes que los pagos del mismo mes)
  const nets = new Map<string, number>();
  for (const e of expenses) {
    let c = 0;
    if (e.paid_by === personId) c += cents(e.amount);
    for (const s of e.shares) if (s.person_id === personId) c -= cents(s.amount);
    if (!c) continue;
    const k = `${e.group_id}|${e.date.slice(0, 7)}`;
    nets.set(k, (nets.get(k) ?? 0) + c);
  }
  for (const [k, c] of nets) {
    const [g, month] = k.split('|');
    if (c) push(g, { at: month, month, c });
  }
  for (const s of settlements) {
    // pagar suma (achica la deuda); cobrar resta (achica lo que le deben)
    const c = (s.from_id === personId ? cents(s.amount) : 0) - (s.to_id === personId ? cents(s.amount) : 0);
    if (c) push(s.group_id, { at: s.date, month: s.date.slice(0, 7), c });
  }

  const out: Record<string, { owes: number; owed: number }> = {};
  for (const evs of byGroup.values()) {
    evs.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const open: { month: string; c: number }[] = [];
    for (const ev of evs) {
      let c = ev.c;
      // cancela con lo más viejo de signo contrario
      while (c && open.length && Math.sign(open[0].c) !== Math.sign(c)) {
        const x = Math.min(Math.abs(c), Math.abs(open[0].c));
        c -= Math.sign(c) * x;
        open[0].c -= Math.sign(open[0].c) * x;
        if (!open[0].c) open.shift();
      }
      // lo que sobra queda abierto en su mes (un pago de más queda en el mes del pago)
      if (c) open.push({ month: ev.month, c });
    }
    // en un grupo lo abierto es todo del mismo signo; entre grupos se muestran los dos lados
    for (const o of open) {
      const m = (out[o.month] ??= { owes: 0, owed: 0 });
      if (o.c < 0) m.owes -= o.c;
      else m.owed += o.c;
    }
  }
  return Object.fromEntries(Object.entries(out).map(([m, s]) => [m, { owes: s.owes / 100, owed: s.owed / 100 }]));
}

/** "debés $4.100" / "te deben $2.000" / "debés $X · te deben $Y" / "saldado ✓"; para otra persona, "debe" / "le deben" */
export function statusLabel(s: MonthState | undefined, money: (n: number) => string, self = true): string {
  const parts = [];
  if (s && cents(s.owes)) parts.push(t(self ? 'money.status.youOwe' : 'money.status.owes', { amount: money(s.owes) }));
  if (s && cents(s.owed)) parts.push(t(self ? 'money.status.owedYou' : 'money.status.owed', { amount: money(s.owed) }));
  return parts.length ? parts.join(' · ') : t('money.status.settled');
}
