import { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Fab } from '@/components/Button';
import { CollapsibleHeader } from '@/components/Collapsible';
import { EmptyState, ScreenBg, ScreenHeader } from '@/components/Layout';
import { Press } from '@/components/Press';
import { choose } from '@/components/sheets/dialogs';
import { Body, Label, Muted, Title } from '@/components/Text';
import { getKv, setKv, useQuery } from '@/db';
import { ME, myTotals, overview, type ListedExpense } from '@/db/girlmath';
import { money } from '@/features/girlmath/balances';
import { groupByYearMonth, withMonths } from '@/features/girlmath/byPeriod';
import { FixedSection } from '@/features/fixed/FixedSection';
import { openFixedSheet } from '@/features/fixed/FixedSheet';
import { ExpenseRow } from '@/features/girlmath/ExpenseRow';
import { openExpenseSheet } from '@/features/girlmath/ExpenseSheet';
import { openGroupForm } from '@/features/girlmath/GroupFormSheet';
import { openGroupSheet } from '@/features/girlmath/GroupSheet';
import { PeopleFilterRow } from '@/features/girlmath/PeopleSheet';
import { monthStatus, shareOf, statusLabel } from '@/features/girlmath/monthStatus';
import { t } from '@/i18n';
import { useToday } from '@/lib/dates';
import { colors, fonts, phaseColor, phaseInk, TAB_BAR_SPACE } from '@/theme/tokens';
import { useTabTop } from '@/lib/useTabTop';

/** Una fila de la lista de gastos aplanada */
type Row =
  | { kind: 'year' | 'month'; key: string; title: string; right: string }
  | {
      kind: 'expense';
      key: string;
      e: ListedExpense;
      amount: number;
      detail: string;
    }
  | { kind: 'only' | 'none'; key: string };

function Total({ label, value, tone }: { label: string; value: number; tone: 'green' | 'pink' }) {
  const green = tone === 'green';
  return (
    <View
      style={{
        flex: 1,
        borderRadius: 18,
        padding: 14,
        borderWidth: 1,
        backgroundColor: green ? colors.sageWash : colors.blushWash,
        borderColor: green ? colors.sageLine : phaseColor.menstrual,
      }}
    >
      <Label style={{ color: green ? colors.mossDeep : phaseInk.menstrual }}>{label}</Label>
      <Text
        style={{
          fontFamily: fonts.title,
          fontSize: 24,
          color: green ? colors.mossDeep : phaseInk.menstrual,
          marginTop: 4,
        }}
      >
        {money(value)}
      </Text>
    </View>
  );
}

export default function GirlMathScreen() {
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<Row>>(null);
  useTabTop(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }));
  // todo en una lectura de pocas consultas (antes eran varias por grupo, GEN-06)
  const data = useQuery(overview);
  const list = data.summaries;
  // los totales salen de los mismos resúmenes (antes se recalculaba todo dos veces)
  const totals = useMemo(() => myTotals(list), [list]);
  const all = data.expenses;
  const paid = data.settlements;
  // los chips de filtro: "yo" y las personas con movimiento que no están ocultas (GM-08)
  const chips = data.chips;
  // de quién se miran los gastos: 'total' o el id de una persona (GM-08)
  const [view, setView] = useState(() => getKv('gm_view') ?? ME);
  // si la vista guardada quedó oculta o sin movimiento, cae en "yo"
  const who = view === 'total' || chips.some((p) => p.id === view) ? view : ME;
  const pick = (v: string) => {
    setView(v);
    setKv('gm_view', v);
  };
  const statusOf = who === 'total' ? ME : who;
  const status = useMemo(() => monthStatus(all, paid, statusOf), [all, paid, statusOf]);
  const years = useMemo(() => {
    // con una persona: los gastos donde tiene parte o que pagó ella (aunque su parte sea 0)
    const byWho =
      who === 'total'
        ? groupByYearMonth(all, (e) => e.amount)
        : groupByYearMonth(
            // también los pagos que recibió: se ven, pero no suman a lo que gastó (GM-06)
            all.filter((e) => shareOf(e, who) !== null || e.paid_by === who || e.settlement?.to === who),
            (e) => shareOf(e, who) ?? 0,
          );
    // los meses con algo pendiente aparecen aunque no tengan gastos (un pago de más)
    return withMonths(byWho, Object.keys(status));
  }, [all, who, status]);
  const thisMonth = useToday().slice(0, 7);
  // qué años y meses están abiertos (por defecto, el año y el mes de hoy)
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const isOpen = useCallback((key: string) => toggled[key] ?? (key === thisMonth || key === thisMonth.slice(0, 4)), [toggled, thisMonth]);
  const toggle = useCallback((key: string) => setToggled((o) => ({ ...o, [key]: !isOpen(key) })), [isOpen]);
  // la lista de gastos aplanada: solo existen las filas de lo que está abierto, y se dibujan las que se ven
  const rows = useMemo(() => {
    const out: Row[] = [];
    if (all.length === 0) return out;
    if (years.length === 0) out.push({ kind: 'none', key: 'none' });
    for (const y of years) {
      out.push({
        kind: 'year',
        key: y.year,
        title: y.year,
        right: money(y.total),
      });
      if (!isOpen(y.year)) continue;
      for (const m of y.months) {
        out.push({
          kind: 'month',
          key: m.key,
          title: m.label,
          right: `${money(m.total)} · ${statusLabel(status[m.key], money, statusOf === ME)}`,
        });
        if (!isOpen(m.key)) continue;
        if (m.items.length === 0) out.push({ kind: 'only', key: `${m.key}-only` });
        for (const e of m.items) {
          const received = who !== 'total' && e.settlement?.to === who;
          const part = who === 'total' || received ? e.amount : shareOf(e, who);
          // pagó sin tener parte: se ve lo que pagó y su parte en $0
          const group = e.fixed_id ? t('money.screen.fixedRow') : e.group_id ? e.group_name : t('money.screen.personalRow');
          const detail =
            part === null ? t(who === ME ? 'money.screen.youPaidAmount' : 'money.screen.paidAmount', { group, amount: money(e.amount) }) : group;
          out.push({
            kind: 'expense',
            key: e.id,
            e,
            amount: part ?? 0,
            detail,
          });
        }
      }
    }
    return out;
  }, [all.length, years, isOpen, status, statusOf, who]);

  const add = async () => {
    // sin grupos igual se ofrece "gasto": un fijo no necesita grupo (GM-09)
    const pick = await choose<'expense' | 'group'>(t('money.screen.addTitle'), [
      {
        key: 'expense',
        label: t('money.screen.addExpense'),
        hint: t('money.screen.addExpenseHint'),
        icon: 'coins',
      },
      {
        key: 'group',
        label: t('money.screen.addGroup'),
        hint: t('money.screen.addGroupHint'),
        icon: 'plus',
      },
    ]);
    if (pick === 'expense') openExpenseSheet();
    if (pick === 'group') openGroupForm();
  };

  return (
    <ScreenBg>
      <FlatList
        ref={listRef}
        data={rows}
        keyExtractor={(r) => r.key}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: insets.bottom + TAB_BAR_SPACE + 70,
        }}
        initialNumToRender={12}
        windowSize={7}
        ListHeaderComponentStyle={{ gap: 14, marginBottom: 14 }}
        ListHeaderComponent={
          <>
            <ScreenHeader title={t('money.screen.title')} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Total label={t('money.screen.owedToMe')} value={totals.owedToMe} tone="green" />
              <Total label={t('money.screen.iOwe')} value={totals.iOwe} tone="pink" />
            </View>

            <Title style={{ marginTop: 4 }}>{t('money.screen.groups')}</Title>
            {list.length === 0 ? (
              <View style={{ gap: 10 }}>
                <EmptyState title={t('money.screen.emptyTitle')} hint={t('money.screen.emptyHint')} />
                <Button label={t('money.screen.createGroup')} icon="plus" onPress={() => openGroupForm()} />
              </View>
            ) : (
              list.map((s) => (
                <Press
                  key={s.group.id}
                  onPress={() => openGroupSheet(s.group.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.group.name}, ${t(s.mine >= 0 ? 'money.screen.owedToMeAmount' : 'money.screen.iOweAmount', { amount: money(Math.abs(s.mine)) })}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    padding: 12,
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.line,
                    backgroundColor: colors.card,
                  }}
                >
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 14,
                      backgroundColor: colors.paperDeep,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 20 }}>{s.group.emoji}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Body style={{ fontFamily: fonts.bodyBold }}>{s.group.name}</Body>
                    <Muted numberOfLines={1}>
                      {s.members
                        .filter((m) => m.id !== 'me')
                        .map((m) => m.name)
                        .join(', ')}
                    </Muted>
                  </View>
                  <Text
                    style={{
                      flexShrink: 1,
                      maxWidth: '45%',
                      textAlign: 'right',
                      fontFamily: fonts.bodyBold,
                      fontSize: 13,
                      color: Math.abs(s.mine) < 0.01 ? colors.inkSoft : s.mine > 0 ? colors.mossDeep : phaseInk.menstrual,
                    }}
                  >
                    {Math.abs(s.mine) < 0.01
                      ? t('money.screen.settledUp')
                      : t(s.mine > 0 ? 'money.screen.owedToMeAmount' : 'money.screen.iOweAmount', { amount: money(Math.abs(s.mine)) })}
                  </Text>
                </Press>
              ))
            )}

            <FixedSection />
            {all.length > 0 && (
              <>
                <Title style={{ marginTop: 4 }}>{t('money.screen.expenses')}</Title>
                {/* la fila aparece si hay alguien además de "yo" (aunque esté oculto), para poder abrir "personas" (GM-13) */}
                {data.hasPeople && <PeopleFilterRow chips={chips} value={who} onChange={pick} />}
              </>
            )}
          </>
        }
        renderItem={({ item: r }) =>
          r.kind === 'year' ? (
            <CollapsibleHeader title={r.title} right={r.right} open={isOpen(r.key)} onToggle={() => toggle(r.key)} />
          ) : r.kind === 'month' ? (
            <View style={{ paddingLeft: 10 }}>
              <CollapsibleHeader level={2} title={r.title} right={r.right} open={isOpen(r.key)} onToggle={() => toggle(r.key)} />
            </View>
          ) : r.kind === 'expense' ? (
            <View style={{ paddingLeft: 10 }}>
              <ExpenseRow e={r.e} amount={r.amount} detail={r.detail} onPress={r.e.fixed_id ? () => openFixedSheet(r.e.fixed_id!) : r.e.settlement ? () => openGroupSheet(r.e.group_id!) : undefined} />
            </View>
          ) : (
            <Muted style={{ paddingLeft: 10 }}>{r.kind === 'only' ? t('money.screen.onlyPayments') : t('money.screen.noExpenses')}</Muted>
          )
        }
      />
      <Fab label={t('money.screen.fab')} onPress={add} />
    </ScreenBg>
  );
}
