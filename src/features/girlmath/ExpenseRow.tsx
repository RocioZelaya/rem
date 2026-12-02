import { Body, Muted } from '@/components/Text';
import { Press } from '@/components/Press';
import { t } from '@/i18n';
import { fmt } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';
import { money } from './balances';
import { openExpenseSheet } from './ExpenseSheet';

/**
 * Fila de gasto: día, título y un detalle (grupo o quién pagó) con el monto (`amount`: otro monto a mostrar, p. ej. la parte de alguien).
 * `onPress`: qué abre en lugar del gasto (p. ej. el fijo de un pago sin gasto de grupo).
 */
export function ExpenseRow({
  e,
  detail,
  amount = e.amount,
  onPress,
}: {
  e: { id: string; date: string; title: string; amount: number };
  detail: string;
  amount?: number;
  onPress?: () => void;
}) {
  return (
    <Press
      onPress={onPress ?? (() => openExpenseSheet({ id: e.id }))}
      accessibilityRole="button"
      accessibilityLabel={`${e.title}, ${money(amount)}, ${fmt(e.date, t('money.patterns.dayMonth'))}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}
    >
      <Muted style={{ width: 46 }}>{fmt(e.date, t('money.patterns.dayShort'))}</Muted>
      <Body style={{ flex: 1, minWidth: 72, fontFamily: fonts.bodySemi }} numberOfLines={1}>
        {e.title}
      </Body>
      {/* un detalle largo ("grupo · pagaste $X · $Y") baja de renglón en vez de cortarse o tapar el título */}
      <Muted style={{ flexShrink: 1, maxWidth: '62%', textAlign: 'right', paddingVertical: 4 }}>
        {detail} · {money(amount)}
      </Muted>
    </Press>
  );
}
