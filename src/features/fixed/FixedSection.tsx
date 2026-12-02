import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { IconButton } from '@/components/Button';
import { Press } from '@/components/Press';
import { notify } from '@/components/sheets/dialogs';
import { Body, Muted, Title } from '@/components/Text';
import { offerUndo, toast } from '@/components/UndoToast';
import { useQuery } from '@/db';
import { fixed, type Fixed, type FixedPayment } from '@/db/fixed';
import { money } from '@/features/girlmath/balances';
import { t } from '@/i18n';
import { dayKey, useToday } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';
import { openFixedSheet } from './FixedSheet';
import { currentPeriod, fixedTotals, lastPayment, statusLabel, type Period } from './period';
import { startPayment } from './pay';
import { markFixedPaid } from './useFixedPaymentCheck';

async function pay(f: Fixed, period: string) {
  const r = await startPayment(f, period);
  if (r.opened) return;
  const copied = f.alias ? t('money.fixed.copiedAlias', { alias: f.alias }) : t('money.fixed.openApp');
  const notice = f.variable ? t('money.fixed.noticeVariable') : t('money.fixed.noticeAmount');
  if (r.reason === 'missing') await notify(t('money.fixed.notFound', { app: r.appLabel ?? '' }), `${copied} ${notice}`);
  else toast(f.alias ? t('money.fixed.aliasCopied') : f.variable ? t('money.fixed.leftNotice') : t('money.fixed.leftNoticeAmount'));
}

interface Row {
  f: Fixed;
  period: Period;
  payment: FixedPayment | null;
  last: number | null;
}

/** "alquiler · $350.000"; los variables: lo pagado este período o "la vez pasada $X" (nada si nunca se pagó) */
function amountLabel({ f, payment, last }: Row) {
  if (payment) return money(payment.amount);
  if (!f.variable) return money(f.amount);
  return last !== null ? t('money.fixed.lastTime', { amount: money(last) }) : null;
}

function FixedRow({ row }: { row: Row }) {
  const { f, period, payment } = row;
  const paid = !!payment;
  const status = statusLabel(period, payment?.paid_on ?? null);
  const amount = amountLabel(row);
  return (
    <Press
      onPress={() => openFixedSheet(f.id)}
      accessibilityRole="button"
      accessibilityLabel={`${f.name}${amount ? `, ${amount}` : ''}, ${status}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}
    >
      <View style={{ flex: 1 }}>
        <Body style={{ fontFamily: fonts.bodySemi }} numberOfLines={1}>
          {f.name}
          {amount ? ` · ${amount}` : ''}
        </Body>
        <Text style={{ fontFamily: fonts.body, fontSize: 13, color: paid ? colors.mossDeep : colors.inkSoft }}>{status}</Text>
      </View>
      {paid ? (
        <IconButton
          name="check"
          label={t('money.fixed.unmarkA11y', { name: f.name })}
          color={colors.moss}
          onPress={() => offerUndo(t('money.fixed.unmarked'), fixed.unpay(f.id, period.key))}
        />
      ) : (
        <>
          <IconButton name="check" label={t('money.fixed.markA11y', { name: f.name })} color={colors.inkSoft} onPress={() => markFixedPaid(f, period.key)} />
          <Press
            onPress={() => pay(f, period.key)}
            accessibilityRole="button"
            accessibilityLabel={t('money.fixed.payA11y', { name: f.name })}
            style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: colors.moss }}
          >
            <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13, color: colors.card }}>{t('money.fixed.pay')}</Text>
          </Press>
        </>
      )}
    </Press>
  );
}

/**
 * Sección "fijos" de girl math (GM-09): cada fijo con su período actual. Se crean desde "gasto nuevo";
 * sin fijos la sección no aparece. ("¿lo pagaste?" está en useFixedPaymentCheck.)
 */
export function FixedSection() {
  const today = useToday();
  const list = useQuery(() => fixed.list());
  const payments = useQuery(() => fixed.allPayments());
  const rows = useMemo(
    () =>
      list.map((f): Row => {
        const mine = payments.get(f.id);
        const period = currentPeriod(f.freq, dayKey(new Date(f.created_at)), today);
        return { f, period, payment: mine?.get(period.key) ?? null, last: lastPayment(mine?.values() ?? [])?.amount ?? null };
      }),
    [list, payments, today],
  );
  const totals = useMemo(
    () => fixedTotals(rows.map((r) => ({ amount: r.f.amount, variable: r.f.variable, paid: r.payment?.amount ?? null, last: r.last }))),
    [rows],
  );
  if (list.length === 0) return null;

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, minHeight: 32 }}>
        <Title style={{ flex: 1 }}>{t('money.fixed.title')}</Title>
        <Muted>{t('money.fixed.paidOfTotal', { paid: money(totals.paid), total: money(totals.total) })}</Muted>
      </View>
      {rows.map((r) => (
        <FixedRow key={r.f.id} row={r} />
      ))}
    </View>
  );
}
