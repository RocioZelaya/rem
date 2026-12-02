import { useEffect } from 'react';
import { AppState } from 'react-native';
import { confirm } from '@/components/sheets/dialogs';
import { offerUndo } from '@/components/UndoToast';
import { fixed, type Fixed } from '@/db/fixed';
import { t } from '@/i18n';
import { dayKey } from '@/lib/dates';
import { askAmount } from './askAmount';
import { dropPayment, finishPayment, payText, pendingPayment } from './pay';

/**
 * Marca el período como pagado (hoy), saca su aviso y ofrece deshacer.
 * Los de monto variable (GM-11) primero preguntan "¿cuánto pagaste?" (cerrar esa sheet no marca nada).
 */
export async function markFixedPaid(f: Fixed, period: string) {
  let amount = f.amount;
  if (f.variable) {
    const n = await askAmount(f.name, fixed.lastAmount(f.id));
    // cerrar "¿cuánto pagaste?" no marca nada ni saca el aviso del pago en curso
    if (n === null) return;
    amount = n;
  }
  dropPayment(f.id);
  offerUndo(t('money.fixed.paidToast', { name: f.name }), fixed.markPaid(f.id, period, dayKey(new Date()), amount));
}

/** Al volver a rem después de "pagar": pregunta si lo pagó y, si dice que sí, lo marca */
async function askIfPaid() {
  const p = pendingPayment();
  if (!p) return;
  finishPayment(p);
  const f = fixed.get(p.id);
  if (!f || fixed.paymentOf(f.id, p.period)) return;
  const yes = await confirm({ title: t('money.fixed.didYouPay'), message: `${f.name}: ${payText(f)}`, confirmLabel: t('money.fixed.yesPaid') });
  if (yes) await markFixedPaid(f, p.period);
}

/**
 * Va en el layout raíz (con la base ya abierta): al abrir rem o volver a ella con un pago de un fijo en curso
 * (GM-10), pregunta "¿lo pagaste?" desde cualquier pantalla.
 */
export function useFixedPaymentCheck() {
  useEffect(() => {
    askIfPaid();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && askIfPaid());
    return () => sub.remove();
  }, []);
}
