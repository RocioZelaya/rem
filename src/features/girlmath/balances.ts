/** Cuentas de gastos compartidos (estilo Splitwise). Todo en centavos para no arrastrar decimales. */
import { lang, thousands } from '@/i18n';

export interface ExpenseLike {
  paid_by: string;
  amount: number;
  shares: { person_id: string; amount: number }[];
}

export interface SettlementLike {
  from_id: string;
  to_id: string;
  amount: number;
}

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

const cents = (n: number) => Math.round(n * 100);

/** Saldo por persona: positivo = le deben, negativo = debe */
export function balancesOf(expenses: ExpenseLike[], settlements: SettlementLike[] = []): Record<string, number> {
  const b: Record<string, number> = {};
  const add = (p: string, c: number) => (b[p] = (b[p] ?? 0) + c);
  for (const e of expenses) {
    add(e.paid_by, cents(e.amount));
    for (const s of e.shares) add(s.person_id, -cents(s.amount));
  }
  for (const s of settlements) {
    add(s.from_id, cents(s.amount));
    add(s.to_id, -cents(s.amount));
  }
  return Object.fromEntries(Object.entries(b).map(([p, c]) => [p, c / 100]));
}

/** Mínima cantidad (aproximada) de transferencias para saldar: el que más debe le paga al que más le deben */
export function simplify(balances: Record<string, number>): Transfer[] {
  const debtors = Object.entries(balances)
    .filter(([, v]) => cents(v) < 0)
    .map(([p, v]) => ({ p, c: -cents(v) }));
  const creditors = Object.entries(balances)
    .filter(([, v]) => cents(v) > 0)
    .map(([p, v]) => ({ p, c: cents(v) }));
  const out: Transfer[] = [];
  while (debtors.length && creditors.length) {
    debtors.sort((a, b) => b.c - a.c);
    creditors.sort((a, b) => b.c - a.c);
    const d = debtors[0];
    const c = creditors[0];
    const x = Math.min(d.c, c.c);
    out.push({ from: d.p, to: c.p, amount: x / 100 });
    d.c -= x;
    c.c -= x;
    if (d.c === 0) debtors.shift();
    if (c.c === 0) creditors.shift();
  }
  return out;
}

/** Divide en partes iguales repartiendo los centavos que sobran entre los primeros */
export function splitEqual(amount: number, people: string[]): { person_id: string; amount: number }[] {
  if (people.length === 0) return [];
  const total = cents(amount);
  const base = Math.floor(total / people.length);
  let rest = total - base * people.length;
  return people.map((p) => {
    const extra = rest > 0 ? 1 : 0;
    rest -= extra;
    return { person_id: p, amount: (base + extra) / 100 };
  });
}

/** Divide por porcentajes (que suman 100): cada uno su parte para abajo y los centavos que sobran a los de mayor resto (nunca negativo) */
export function splitPercent(amount: number, percents: Record<string, number>): { person_id: string; amount: number }[] {
  const total = cents(amount);
  const entries = Object.entries(percents).filter(([, v]) => v > 0);
  const sum = entries.reduce((s, [, v]) => s + v, 0);
  if (!sum) return [];
  const raw = entries.map(([p, pct]) => ({ p, exact: (total * pct) / sum }));
  const out = raw.map((r) => ({ p: r.p, c: Math.floor(r.exact + 1e-9), frac: r.exact - Math.floor(r.exact + 1e-9) }));
  let rest = total - out.reduce((s, o) => s + o.c, 0);
  [...out].sort((a, b) => b.frac - a.frac).forEach((o) => {
    if (rest > 0) {
      o.c++;
      rest--;
    }
  });
  return out.map((o) => ({ person_id: o.p, amount: o.c / 100 }));
}

/** "$12.300" o "$12.300,50" (en inglés "$12,300" o "$12,300.50") */
export function money(n: number): string {
  const c = Math.abs(cents(n));
  const int = thousands(Math.floor(c / 100));
  const dec = c % 100;
  const sep = lang() === 'es' ? ',' : '.';
  return `${n < 0 ? '-' : ''}$${int}${dec ? `${sep}${String(dec).padStart(2, '0')}` : ''}`;
}

/** Un monto para prellenar un campo: "12,5" en castellano, "12.5" en inglés */
export const amountInput = (n: number) => (lang() === 'es' ? String(n).replace('.', ',') : String(n));

/** Interpreta "12.300,50", "12300.5" o "12300" (en inglés "12,300.50", "12300.5" o "12300") */
export function parseMoney(s: string): number | null {
  const t = s.trim().replace(/\$/g, '');
  if (!t) return null;
  const normalized =
    lang() === 'es'
      ? /,\d{1,2}$/.test(t)
        ? t.replace(/\./g, '').replace(',', '.')
        : t.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')
      : t.replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}
