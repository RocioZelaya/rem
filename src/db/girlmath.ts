import { all, first, getKvJson, restore, run, setKv, snapshot, tx } from './index';
import { newId } from '@/lib/random';
import { t } from '@/i18n';
import { balancesOf, simplify, type Transfer } from '@/features/girlmath/balances';

export const ME = 'me';

export interface Person {
  id: string;
  name: string;
  color: string;
}
export interface Group {
  id: string;
  name: string;
  emoji: string;
  created_at: number;
}
export type SplitKind = 'equal' | 'exact' | 'percent';
export interface Expense {
  id: string;
  /** null = gasto personal, sin grupo (GM-12): pagado por "yo" y con toda la parte mía */
  group_id: string | null;
  title: string;
  amount: number;
  paid_by: string;
  date: string;
  split_kind: SplitKind;
  shares: { person_id: string; amount: number }[];
}
/** Fila de "gastos" (GM-06): un gasto (de grupo o personal, GM-12), el pago de un fijo (`fixed_id`) o un pago de "saldar" (`settlement`) */
export type ListedExpense = Expense & { group_name: string; fixed_id?: string; settlement?: { from: string; to: string } };

export interface Settlement {
  id: string;
  group_id: string;
  from_id: string;
  to_id: string;
  amount: number;
  date: string;
}

export interface GroupSummary {
  group: Group;
  members: Person[];
  balances: Record<string, number>;
  transfers: Transfer[];
  /** Mi saldo en el grupo: positivo = me deben */
  mine: number;
}

const PALETTE = ['#F2CBD3', '#D3E0CC', '#D5E4ED', '#DDD3EA', '#F3E2C7', '#EBB7C1'];

export const people = {
  list: () => all<Person>("SELECT * FROM people ORDER BY id = 'me' DESC, name"),
  get: (id: string) => first<Person>('SELECT * FROM people WHERE id = ?', [id]),
  /** La persona con ese nombre (sin importar mayúsculas), o una nueva: sumar dos veces el mismo nombre no la duplica (GM-04) */
  findOrAdd(name: string): Person {
    const found = first<Person>("SELECT * FROM people WHERE lower(trim(name)) = lower(?) ORDER BY id = 'me' DESC LIMIT 1", [name.trim()]);
    return found ?? people.add(name);
  },
  add(name: string): Person {
    const count = first<{ n: number }>('SELECT COUNT(*) AS n FROM people')?.n ?? 0;
    const p = { id: newId(), name: name.trim(), color: PALETTE[count % PALETTE.length] };
    run('INSERT INTO people (id, name, color) VALUES (?,?,?)', [p.id, p.name, p.color]);
    return p;
  },
  /** Todas menos "yo", con cuánto movimiento tiene cada una (sheet "personas", GM-13) */
  usage: () =>
    all<PersonUsage>(
      `SELECT p.*,
        (SELECT COUNT(*) FROM expenses e WHERE e.paid_by = p.id OR EXISTS (SELECT 1 FROM expense_shares s WHERE s.expense_id = e.id AND s.person_id = p.id)) AS expenses,
        (SELECT COUNT(*) FROM expenses e WHERE e.paid_by = p.id) AS paid,
        (SELECT COUNT(*) FROM settlements t WHERE t.from_id = p.id OR t.to_id = p.id) AS payments
      FROM people p WHERE p.id <> ? ORDER BY lower(p.name), p.id`,
      [ME],
    ),
  /**
   * Borra a una persona y todo lo suyo (GM-13): sus partes (cada gasto baja a la suma de las partes que quedan, y si no
   * queda ninguna se borra), los gastos que pagó, sus pagos, sus grupos y su ojito. "yo" nunca se borra.
   * Devuelve cómo deshacerlo, tal cual estaba.
   */
  remove(id: string): () => void {
    if (id === ME) return () => {};
    const TOUCHED = 'id IN (SELECT id FROM expenses WHERE paid_by = ?1 UNION SELECT expense_id FROM expense_shares WHERE person_id = ?1)';
    const snaps = [
      snapshot('people', 'id = ?', [id]),
      snapshot('group_members', 'person_id = ?', [id]),
      snapshot('settlements', 'from_id = ?1 OR to_id = ?1', [id]),
      snapshot('expenses', TOUCHED, [id]),
      snapshot('expense_shares', `expense_id IN (SELECT id FROM expenses WHERE ${TOUCHED})`, [id]),
    ];
    const hidden = hiddenPeople();
    tx(() => {
      const shared = all<{ expense_id: string }>('SELECT expense_id FROM expense_shares WHERE person_id = ?', [id]).map((r) => r.expense_id);
      run('DELETE FROM expense_shares WHERE expense_id IN (SELECT id FROM expenses WHERE paid_by = ?)', [id]);
      run('DELETE FROM expenses WHERE paid_by = ?', [id]);
      run('DELETE FROM expense_shares WHERE person_id = ?', [id]);
      for (const eid of shared) {
        const left = first<{ n: number; total: number | null }>('SELECT COUNT(*) AS n, SUM(amount) AS total FROM expense_shares WHERE expense_id = ?', [eid]);
        if (!left?.n) run('DELETE FROM expenses WHERE id = ?', [eid]);
        else run('UPDATE expenses SET amount = ? WHERE id = ?', [Math.round((left.total ?? 0) * 100) / 100, eid]);
      }
      run('DELETE FROM settlements WHERE from_id = ? OR to_id = ?', [id, id]);
      run('DELETE FROM group_members WHERE person_id = ?', [id]);
      run('DELETE FROM people WHERE id = ?', [id]);
    });
    if (hidden.includes(id)) setHiddenPeople(hidden.filter((h) => h !== id));
    return () => {
      restore(snaps);
      if (hidden.includes(id)) setHiddenPeople([...hiddenPeople().filter((h) => h !== id), id]);
    };
  },
};

export type PersonUsage = Person & { expenses: number; paid: number; payments: number };

/** Personas cuyo chip de filtro está oculto (GM-13): kv `gm_hidden_people`, JSON con ids */
export const HIDDEN_PEOPLE_KEY = 'gm_hidden_people';
export const hiddenPeople = (): string[] => {
  const v = getKvJson<unknown>(HIDDEN_PEOPLE_KEY, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
};
export const setHiddenPeople = (ids: string[]) => setKv(HIDDEN_PEOPLE_KEY, JSON.stringify([...new Set(ids)]));
export const toggleHiddenPerson = (id: string) => {
  const h = hiddenPeople();
  setHiddenPeople(h.includes(id) ? h.filter((x) => x !== id) : [...h, id]);
};

/** Quiénes tienen algún movimiento: parte en un gasto, pagaron uno, o un pago de "saldar" (GM-08) */
export function involvedIds(list: { paid_by: string; shares: { person_id: string }[] }[], pays: { from_id: string; to_id: string }[]): Set<string> {
  const out = new Set<string>();
  for (const e of list) {
    out.add(e.paid_by);
    for (const s of e.shares) out.add(s.person_id);
  }
  for (const s of pays) {
    out.add(s.from_id);
    out.add(s.to_id);
  }
  return out;
}

/** Los chips de filtro (GM-08): "yo" siempre; el resto, con movimiento y sin ocultar */
export const chipPeople = (list: Person[], involved: Set<string>, hidden: string[]): Person[] =>
  list.filter((p) => p.id === ME || (involved.has(p.id) && !hidden.includes(p.id)));

function expensesOf(groupId: string): Expense[] {
  const rows = all<Omit<Expense, 'shares'>>('SELECT * FROM expenses WHERE group_id = ? ORDER BY date DESC, created_at DESC', [groupId]);
  const shares = all<{ expense_id: string; person_id: string; amount: number }>(
    'SELECT s.* FROM expense_shares s JOIN expenses e ON e.id = s.expense_id WHERE e.group_id = ?',
    [groupId],
  );
  const byExpense = new Map<string, { person_id: string; amount: number }[]>();
  for (const s of shares) byExpense.set(s.expense_id, [...(byExpense.get(s.expense_id) ?? []), { person_id: s.person_id, amount: s.amount }]);
  return rows.map((r) => ({ ...r, shares: byExpense.get(r.id) ?? [] }));
}

export const groups = {
  list: () => all<Group>('SELECT * FROM groups ORDER BY created_at DESC'),
  get: (id: string) => first<Group>('SELECT * FROM groups WHERE id = ?', [id]),
  members: (groupId: string) =>
    all<Person>("SELECT p.* FROM people p JOIN group_members m ON m.person_id = p.id WHERE m.group_id = ? ORDER BY p.id = 'me' DESC, p.name", [
      groupId,
    ]),
  create(name: string, emoji: string, memberIds: string[]): string {
    const id = newId();
    tx(() => {
      run('INSERT INTO groups (id, name, emoji, created_at) VALUES (?,?,?,?)', [id, name.trim(), emoji, Date.now()]);
      for (const p of new Set([ME, ...memberIds])) run('INSERT OR IGNORE INTO group_members (group_id, person_id) VALUES (?,?)', [id, p]);
    });
    return id;
  },
  addMember: (groupId: string, personId: string) =>
    run('INSERT OR IGNORE INTO group_members (group_id, person_id) VALUES (?,?)', [groupId, personId]),
  /** Cuántos gastos (tiene parte o pagó) y pagos tiene alguien en un grupo: si saca, las cuentas pueden no cerrar (GM-04) */
  memberUsage: (groupId: string, personId: string): number =>
    first<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM expenses e WHERE e.group_id = ?1 AND (e.paid_by = ?2 OR EXISTS (SELECT 1 FROM expense_shares s WHERE s.expense_id = e.id AND s.person_id = ?2)))
        + (SELECT COUNT(*) FROM settlements t WHERE t.group_id = ?1 AND (t.from_id = ?2 OR t.to_id = ?2)) AS n`,
      [groupId, personId],
    )?.n ?? 0,
  /** Saca a alguien de un grupo (no a "yo"); sus gastos y pagos quedan. Devuelve cómo deshacerlo (GM-04) */
  removeMember(groupId: string, personId: string): () => void {
    if (personId === ME) return () => {};
    run('DELETE FROM group_members WHERE group_id = ? AND person_id = ?', [groupId, personId]);
    return () => groups.addMember(groupId, personId);
  },
  /** Cambia nombre/emoji y suma personas (sacar es aparte: `removeMember`) */
  edit(id: string, name: string, emoji: string, addIds: string[]) {
    tx(() => {
      run('UPDATE groups SET name = ?, emoji = ? WHERE id = ?', [name.trim(), emoji, id]);
      for (const p of addIds) run('INSERT OR IGNORE INTO group_members (group_id, person_id) VALUES (?,?)', [id, p]);
    });
  },
  /** Borra el grupo con todos sus gastos; devuelve cómo deshacerlo */
  remove(id: string): () => void {
    const SHARES = 'expense_id IN (SELECT id FROM expenses WHERE group_id = ?)';
    const snaps = [
      snapshot('groups', 'id = ?', [id]),
      snapshot('group_members', 'group_id = ?', [id]),
      snapshot('expenses', 'group_id = ?', [id]),
      snapshot('expense_shares', SHARES, [id]),
      snapshot('settlements', 'group_id = ?', [id]),
    ];
    tx(() => {
      run(`DELETE FROM expense_shares WHERE ${SHARES}`, [id]);
      run('DELETE FROM expenses WHERE group_id = ?', [id]);
      run('DELETE FROM settlements WHERE group_id = ?', [id]);
      run('DELETE FROM group_members WHERE group_id = ?', [id]);
      run('DELETE FROM groups WHERE id = ?', [id]);
    });
    return () => restore(snaps);
  },
  expenses: expensesOf,
  settlements: (groupId: string) => all<Settlement>('SELECT * FROM settlements WHERE group_id = ? ORDER BY date DESC', [groupId]),
  summary(groupId: string): GroupSummary | null {
    const group = groups.get(groupId);
    if (!group) return null;
    const balances = balancesOf(expensesOf(groupId), groups.settlements(groupId));
    return { group, members: groups.members(groupId), balances, transfers: simplify(balances), mine: balances[ME] ?? 0 };
  },
};

export const expenses = {
  get(id: string): Expense | null {
    const r = first<Omit<Expense, 'shares'>>('SELECT * FROM expenses WHERE id = ?', [id]);
    if (!r) return null;
    return { ...r, shares: all<{ person_id: string; amount: number }>('SELECT person_id, amount FROM expense_shares WHERE expense_id = ?', [id]) };
  },
  save(e: Omit<Expense, 'id'> & { id?: string }): string {
    const id = e.id ?? newId();
    tx(() => {
      if (e.id) {
        run('UPDATE expenses SET group_id=?, title=?, amount=?, paid_by=?, date=?, split_kind=? WHERE id=?', [
          e.group_id, e.title, e.amount, e.paid_by, e.date, e.split_kind, id,
        ]);
        run('DELETE FROM expense_shares WHERE expense_id = ?', [id]);
      } else {
        run('INSERT INTO expenses (id, group_id, title, amount, paid_by, date, split_kind, created_at) VALUES (?,?,?,?,?,?,?,?)', [
          id, e.group_id, e.title, e.amount, e.paid_by, e.date, e.split_kind, Date.now(),
        ]);
      }
      for (const s of e.shares) run('INSERT INTO expense_shares (expense_id, person_id, amount) VALUES (?,?,?)', [id, s.person_id, s.amount]);
    });
    return id;
  },
  /** Un gasto personal (GM-12): sin grupo, pagado por mí y todo a mi parte, así no cambia lo que se debe */
  savePersonal(e: { id?: string; title: string; amount: number; date: string }): string {
    return expenses.save({ ...e, group_id: null, paid_by: ME, split_kind: 'exact', shares: [{ person_id: ME, amount: e.amount }] });
  },
  /** Borra el gasto; devuelve cómo deshacerlo */
  remove(id: string): () => void {
    const snaps = [snapshot('expenses', 'id = ?', [id]), snapshot('expense_shares', 'expense_id = ?', [id])];
    tx(() => {
      run('DELETE FROM expense_shares WHERE expense_id = ?', [id]);
      run('DELETE FROM expenses WHERE id = ?', [id]);
    });
    return () => restore(snaps);
  },
  /** Todos los gastos de todos los grupos y los personales (sin grupo, GM-12), más nuevos primero */
  all: () =>
    all<Omit<Expense, 'shares'> & { group_name: string }>(
      "SELECT e.*, COALESCE(g.name, '') AS group_name FROM expenses e LEFT JOIN groups g ON g.id = e.group_id WHERE e.group_id IS NULL OR g.id IS NOT NULL ORDER BY e.date DESC, e.created_at DESC",
    ),
  /** Como `all`, con la parte de cada persona (para mirar los gastos desde una persona) */
  allWithShares(): (Expense & { group_name: string })[] {
    const shares = all<{ expense_id: string; person_id: string; amount: number }>('SELECT expense_id, person_id, amount FROM expense_shares');
    const byExpense = new Map<string, { person_id: string; amount: number }[]>();
    for (const s of shares) byExpense.set(s.expense_id, [...(byExpense.get(s.expense_id) ?? []), { person_id: s.person_id, amount: s.amount }]);
    return expenses.all().map((r) => ({ ...r, shares: byExpense.get(r.id) ?? [] }));
  },
};

export const settlements = {
  /** Anota un pago; devuelve cómo deshacerlo */
  add(s: Omit<Settlement, 'id'>): () => void {
    const id = newId();
    run('INSERT INTO settlements (id, group_id, from_id, to_id, amount, date) VALUES (?,?,?,?,?,?)', [
      id, s.group_id, s.from_id, s.to_id, s.amount, s.date,
    ]);
    return () => run('DELETE FROM settlements WHERE id = ?', [id]);
  },
  /** Cambia el día de un pago (GM-04); devuelve cómo deshacerlo */
  setDate(id: string, date: string): () => void {
    const prev = first<{ date: string }>('SELECT date FROM settlements WHERE id = ?', [id])?.date;
    if (!prev || prev === date) return () => {};
    run('UPDATE settlements SET date = ? WHERE id = ?', [date, id]);
    return () => run('UPDATE settlements SET date = ? WHERE id = ?', [prev, id]);
  },
  /** Borra un pago; devuelve cómo deshacerlo */
  remove(id: string): () => void {
    const snaps = [snapshot('settlements', 'id = ?', [id])];
    run('DELETE FROM settlements WHERE id = ?', [id]);
    return () => restore(snaps);
  },
};

/**
 * Todo lo que muestra la pantalla de girl math en pocas consultas (antes eran 4 por grupo, GEN-06):
 * el resumen de cada grupo, todos los gastos con sus partes, todos los pagos y las personas que están en algún grupo.
 */
export function overview() {
  const list = groups.list();
  const allExpenses = expenses.allWithShares();
  const allSettlements = all<Settlement>('SELECT * FROM settlements ORDER BY date DESC');
  const memberRows = all<Person & { group_id: string }>(
    "SELECT p.*, m.group_id FROM people p JOIN group_members m ON m.person_id = p.id ORDER BY p.id = 'me' DESC, p.name",
  );
  const members = new Map<string, Person[]>();
  const everyone = new Map<string, Person>();
  for (const { group_id, ...p } of memberRows) {
    members.set(group_id, [...(members.get(group_id) ?? []), p]);
    if (!everyone.has(p.id)) everyone.set(p.id, p);
  }
  const summaries = list.map((group): GroupSummary => {
    const balances = balancesOf(
      allExpenses.filter((e) => e.group_id === group.id),
      allSettlements.filter((s) => s.group_id === group.id),
    );
    return { group, members: members.get(group.id) ?? [], balances, transfers: simplify(balances), mine: balances[ME] ?? 0 };
  });
  // los pagos de fijos que no anotaron un gasto de grupo (sin grupo, o el grupo ya no está) también quedan en "gastos":
  // pagados por mí y con toda la parte mía, así no cambian lo que se debe (GM-06/09)
  const fixedRows = all<{ fixed_id: string; period: string; paid_on: string; amount: number; name: string; created_at: number }>(
    'SELECT p.fixed_id, p.period, p.paid_on, p.amount, f.name, f.created_at FROM fixed_payments p JOIN fixed_expenses f ON f.id = p.fixed_id WHERE (p.expense_id IS NULL OR NOT EXISTS (SELECT 1 FROM expenses e WHERE e.id = p.expense_id)) AND p.amount > 0',
  ).map(
    (p): ListedExpense => ({
      id: `fixed:${p.fixed_id}:${p.period}`, group_id: '', group_name: '', fixed_id: p.fixed_id, title: p.name, amount: p.amount,
      paid_by: ME, date: p.paid_on, split_kind: 'exact', shares: [{ person_id: ME, amount: p.amount }],
    }),
  );
  // los pagos de "saldar" también: en el mes del pago, con toda la parte de quien pagó (no cambian lo que se debe,
  // de eso se encarga el pago) y suman al total del mes (GM-04/06)
  const nameOf = (pid: string) => (pid === ME ? t('money.me') : everyone.get(pid)?.name ?? '?');
  const groupName = new Map(list.map((g) => [g.id, g.name]));
  const paymentRows = allSettlements.map(
    (s): ListedExpense => ({
      id: `settlement:${s.id}`, group_id: s.group_id, group_name: groupName.get(s.group_id) ?? '', settlement: { from: s.from_id, to: s.to_id },
      title:
        s.from_id === ME
          ? t('money.screen.paymentTo', { to: nameOf(s.to_id) })
          : s.to_id === ME
            ? t('money.screen.paymentFrom', { from: nameOf(s.from_id) })
            : t('money.screen.paymentOther', { from: nameOf(s.from_id), to: nameOf(s.to_id) }),
      amount: s.amount, paid_by: s.from_id, date: s.date, split_kind: 'exact', shares: [{ person_id: s.from_id, amount: s.amount }],
    }),
  );
  // los chips de filtro (GM-08): con movimiento y sin ocultar (una consulta más, de todas las personas)
  const allPeople = people.list();
  const chips = chipPeople(allPeople, involvedIds(allExpenses, allSettlements), hiddenPeople());
  const extra = [...fixedRows, ...paymentRows];
  const listed: ListedExpense[] = extra.length
    ? [...allExpenses, ...extra].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    : allExpenses;
    // `hasPeople`: hay alguien además de "yo" (aunque esté oculto), para poder abrir la sheet "personas" (GM-13)
  return { summaries, expenses: listed, settlements: allSettlements, everyone: [...everyone.values()], chips, hasPeople: allPeople.some((p) => p.id !== ME) };
}

/** Totales de todos los grupos: cuánto me deben y cuánto debo */
export function myTotals(summaries: GroupSummary[] = groups.list().map((g) => groups.summary(g.id)!)): { owedToMe: number; iOwe: number } {
  let owedToMe = 0;
  let iOwe = 0;
  for (const { mine } of summaries) {
    if (mine > 0) owedToMe += mine;
    else iOwe -= mine;
  }
  return { owedToMe, iOwe };
}
