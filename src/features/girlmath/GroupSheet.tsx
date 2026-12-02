import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { CollapsibleHeader } from '@/components/Collapsible';
import { pickDate } from '@/components/DateTimeFields';
import { openMonthPicker } from '@/components/MonthPickerSheet';
import { choose, confirm } from '@/components/sheets/dialogs';
import { askAmount } from '@/features/fixed/askAmount';
import { dayRange, monthRange } from '@/features/fridgle/range';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Press } from '@/components/Press';
import { Body, Label, Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { groups, ME, people, settlements, type Person, type Settlement } from '@/db/girlmath';
import { t } from '@/i18n';
import { dayKey, fmt, fromKey, useToday } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';
import { money } from './balances';
import { ExpenseRow } from './ExpenseRow';
import { openExpenseSheet } from './ExpenseSheet';
import { openGroupEdit } from './GroupFormSheet';
import { canGoNext, inRange, monthOf, shiftMonth, type GroupRange } from './groupFilter';
import { ShareCapture } from './ShareCard';
import { shareDetail, type ShareDetail } from './shareDetail';
import { offerUndo, toast } from '@/components/UndoToast';

// "yo" en listas; en frases, segunda persona ("pagaste", "debés", "te deben")
// alguien que se sacó del grupo puede tener gastos ahí: se busca entre todas las personas (GM-04)
const nameOf = (members: Person[], id: string) => (id === ME ? t('money.me') : (members.find((m) => m.id === id) ?? people.get(id))?.name ?? '?');

/** "le pagaste $X a Ana" / "Ana te pagó $X" / "Ana le pagó $X a Bea" (`tense`: 'paid' ya pagado, 'pay' por pagar) */
const paidText = (members: Person[], from: string, to: string, amount: string, tense: 'paid' | 'pay') => {
  const params = { amount, from: nameOf(members, from), to: nameOf(members, to) };
  if (from === ME) return t(tense === 'paid' ? 'money.group.paidMeTo' : 'money.group.payMeTo', params);
  if (to === ME) return t(tense === 'paid' ? 'money.group.paidToMe' : 'money.group.payToMe', params);
  return t(tense === 'paid' ? 'money.group.paidOther' : 'money.group.payOther', params);
};

/** Un pago anotado con "saldar": tocarlo cambia el día (GM-04); mantener apretado o el tachito lo borra (con deshacer) */
function PaymentRow({ s, members, today }: { s: Settlement; members: Person[]; today: string }) {
  const remove = () => offerUndo(t('money.group.paymentDeleted'), settlements.remove(s.id));
  // sin días futuros; si cambia de mes, en "gastos" de la pantalla principal pasa a ese mes
  const changeDate = () =>
    pickDate(
      s.date,
      (d) => {
        if (d !== s.date) offerUndo(t('money.group.paymentMoved', { date: fmt(d, t('money.patterns.dayMonth')) }), settlements.setDate(s.id, d));
      },
      t('money.group.paymentDateTitle'),
      { maxDate: today },
    );
  const text = paidText(members, s.from_id, s.to_id, money(s.amount), 'paid');
  return (
    <Press
      onPress={changeDate}
      onLongPress={remove}
      accessibilityRole="button"
      accessibilityLabel={`${text}, ${fmt(s.date, t('money.patterns.dayMonth'))}`}
      accessibilityHint={`${t('money.group.tapToChangeDate')}. ${t('money.group.holdToDelete')}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}
    >
      <Muted style={{ width: 46 }}>{fmt(s.date, t('money.patterns.dayShort'))}</Muted>
      <Body style={{ flex: 1 }}>{text}</Body>
      <IconButton name="trash" label={t('money.group.deletePayment')} color={colors.inkSoft} size={18} onPress={remove} />
    </Press>
  );
}

/** GM-16: un mes (mes y año) o un rango desde–hasta, como el filtro de fridgle (FRI-04) */
async function pickFilter(today: string, current: GroupRange, onPick: (r: GroupRange) => void) {
  const how = await choose<'month' | 'range'>(t('money.group.filter'), [
    { key: 'month', label: t('money.group.filterMonth'), hint: t('money.group.filterMonthHint'), icon: 'calendar' },
    { key: 'range', label: t('money.group.filterRange'), hint: t('money.group.filterRangeHint'), icon: 'calendar' },
  ]);
  if (how === 'month')
    openMonthPicker(fromKey(current.from), fromKey(today), (d) => onPick(monthRange(d.getFullYear(), d.getMonth())), t('money.group.filterMonth'));
  if (how === 'range')
    pickDate(
      current.from,
      (from) => pickDate(from, (to) => onPick(dayRange(from, to)), t('money.group.pickTo'), { minDate: from, maxDate: today }),
      t('money.group.pickFrom'),
      { maxDate: today },
    );
}

const filterLabel = (r: GroupRange) =>
  r.month
    ? fmt(r.from, t('money.group.monthPattern'))
    : t('money.group.rangeLabel', { from: fmt(r.from, t('money.group.rangePattern')), to: fmt(r.to, t('money.group.rangePattern')) });

/** ‹ noviembre 2026 › (o el rango con ✕): tocar el texto abre el selector de mes o rango (GM-16) */
function FilterRow({ range, today, onChange }: { range: GroupRange; today: string; onChange: (r: GroupRange) => void }) {
  const label = filterLabel(range);
  const prev = range.month ? shiftMonth(range, -1, today) : null;
  const next = canGoNext(range, today) ? shiftMonth(range, 1, today) : null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {/* con un rango no hay flechas: el lugar vacío deja el texto centrado frente a la ✕ */}
      {range.month ? (
        <IconButton name="back" label={t('money.group.prevMonth')} color={colors.inkSoft} onPress={() => prev && onChange(prev)} />
      ) : (
        <View style={{ width: 40 }} />
      )}
      <Press
        onPress={() => pickFilter(today, range, onChange)}
        accessibilityRole="button"
        accessibilityLabel={t('money.group.filterA11y', { label })}
        style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ fontFamily: fonts.titleSemi, fontSize: 16, color: colors.ink }}>{label}</Text>
      </Press>
      {range.month ? (
        <View style={{ opacity: next ? 1 : 0.3 }} accessibilityState={{ disabled: !next }}>
          <IconButton name="forward" label={t('money.group.nextMonth')} color={colors.inkSoft} onPress={() => next && onChange(next)} />
        </View>
      ) : (
        <IconButton name="close" label={t('money.group.clearFilter')} color={colors.inkSoft} onPress={() => onChange(monthOf(today))} />
      )}
    </View>
  );
}

function GroupDetail({ id }: { id: string }) {
  const { close } = useSheet();
  const today = useToday();
  const summary = useQuery(() => groups.summary(id), [id]);
  const list = useQuery(() => groups.expenses(id), [id]);
  const paid = useQuery(() => groups.settlements(id), [id]);
  // GM-16: gastos y pagos arrancan plegados y filtrados al mes actual ("quién le debe a quién" es siempre el total)
  const [range, setRange] = useState<GroupRange>(() => monthOf(today));
  const [openExpenses, setOpenExpenses] = useState(false);
  const [openPayments, setOpenPayments] = useState(false);
  const shownExpenses = useMemo(() => inRange(list, range), [list, range]);
  const shownPayments = useMemo(() => inRange(paid, range), [paid, range]);
  // GM-17: mientras hay algo acá, la tarjeta se dibuja fuera de la pantalla para copiarla y después se desmonta
  const [sharing, setSharing] = useState<ShareDetail | null>(null);
  if (!summary) return null;
  const { group, members, transfers } = summary;
  const colorOf = (pid: string) => (members.find((m) => m.id === pid) ?? people.get(pid))?.color ?? colors.line;

  const share = () => {
    if (sharing) return;
    const detail = shareDetail(transfers, list, paid);
    if (!detail.entries.length) toast(t('money.group.nobodyOwes'));
    else setSharing(detail);
  };

  // se puede saldar una parte: el monto arranca en lo que se debe y no puede pasarse (GM-04)
  const settle = async (from: string, to: string, owed: number) => {
    const amount = await askAmount(`${paidText(members, from, to, money(owed), 'pay')}.`, owed, {
      title: t('money.group.settle'),
      hint: t('money.group.settleHint'),
      doneLabel: t('money.group.markPaid'),
      max: owed,
      maxError: t('money.group.errTooMuch', { amount: money(owed) }),
    });
    if (amount)
      offerUndo(t('money.group.paymentAdded'), settlements.add({ group_id: id, from_id: from, to_id: to, amount, date: dayKey(new Date()) }));
  };

  const remove = async () => {
    if (
      await confirm({
        title: t('money.group.deleteTitle', { name: group.name }),
        message: t('money.group.deleteMsg'),
        confirmLabel: t('common.delete'),
        destructive: true,
      })
    ) {
      close();
      offerUndo(t('money.group.deleted'), groups.remove(id));
    }
  };

  return (
    <SheetBody
      scroll
      title={`${group.emoji} ${group.name}`}
      right={
        <>
          <IconButton name="upload" label={t('money.group.shareA11y')} color={colors.inkSoft} onPress={share} />
          <IconButton name="sliders" label={t('money.group.editA11y')} color={colors.inkSoft} onPress={() => openGroupEdit(id)} />
          <IconButton name="trash" label={t('money.group.deleteA11y')} color={colors.clay} onPress={remove} />
        </>
      }
    >
      <Muted>{members.map((m) => nameOf(members, m.id)).join(', ')}</Muted>

      <Label>{t('money.group.whoOwes')}</Label>
      {transfers.length === 0 ? (
        <Body style={{ color: colors.moss }}>{t('money.group.allSettled')}</Body>
      ) : (
        transfers.map((tr) => (
          <View key={`${tr.from}-${tr.to}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
            <Body style={{ flex: 1 }}>
              {tr.from === ME ? (
                t('money.group.youOweTo')
              ) : (
                <>
                  <Text style={{ fontFamily: fonts.bodyBold }}>{nameOf(members, tr.from)}</Text>
                  {tr.to === ME ? t('money.group.owesYou') : t('money.group.owes')}
                </>
              )}
              <Text style={{ fontFamily: fonts.bodyBold, color: tr.to === ME ? colors.mossDeep : colors.roseInk }}>{money(tr.amount)}</Text>
              {tr.to === ME ? '' : t('money.group.toName', { name: nameOf(members, tr.to) })}
            </Body>
            <Button label={t('money.group.settle')} tone="soft" onPress={() => settle(tr.from, tr.to, tr.amount)} />
          </View>
        ))
      )}

      <Button label={t('money.group.addExpense')} icon="plus" onPress={() => openExpenseSheet({ groupId: id })} />

      {list.length === 0 && paid.length === 0 ? (
        <Muted>{t('money.group.noExpenses')}</Muted>
      ) : (
        <>
          <FilterRow range={range} today={today} onChange={setRange} />
          <View>
            <CollapsibleHeader title={t('money.group.expenses')} right={String(shownExpenses.length)} open={openExpenses} onToggle={() => setOpenExpenses((o) => !o)} />
            {openExpenses && shownExpenses.length === 0 && <Muted>{t('money.group.nothingInRange')}</Muted>}
            {openExpenses &&
              shownExpenses.map((e) => (
                <ExpenseRow
                  key={e.id}
                  e={e}
                  detail={e.paid_by === ME ? t('money.group.youPaid') : t('money.group.paidBy', { name: nameOf(members, e.paid_by) })}
                />
              ))}
          </View>
          {paid.length > 0 && (
            <View>
              <CollapsibleHeader title={t('money.group.payments')} right={String(shownPayments.length)} open={openPayments} onToggle={() => setOpenPayments((o) => !o)} />
              {openPayments && shownPayments.length === 0 && <Muted>{t('money.group.nothingInRange')}</Muted>}
              {openPayments && shownPayments.map((s) => <PaymentRow key={s.id} s={s} members={members} today={today} />)}
            </View>
          )}
        </>
      )}

      {sharing && (
        <ShareCapture
          title={`${group.emoji} ${group.name}`}
          detail={sharing}
          nameOf={(pid) => nameOf(members, pid)}
          colorOf={colorOf}
          onDone={() => setSharing(null)}
        />
      )}
    </SheetBody>
  );
}

export const openGroupSheet = (id: string) => openSheet(() => <GroupDetail id={id} />);
