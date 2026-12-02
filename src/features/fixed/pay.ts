import * as Clipboard from 'expo-clipboard';
import { requireOptionalNativeModule } from 'expo';
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { getKvJson, setKv } from '@/db';
import type { Fixed } from '@/db/fixed';
import { money } from '@/features/girlmath/balances';
import { t } from '@/i18n';
import { CHANNEL, ensurePermission } from '@/features/notify/scheduler';
import { appLabel, firstOpenable, payApp, type PayApp } from './payApps';

/*
 * "pagar" un fijo (GM-10): ninguna app deja abrir la transferencia ya cargada, así que se copia el alias,
 * se abre la app elegida y queda un aviso fijo con qué transferir. Al volver a rem se pregunta "¿lo pagaste?".
 */

const PENDING_KEY = 'fixed_paying';
/** Pasado este tiempo ya no se pregunta al volver (se olvidó o lo pagó por otro lado) */
const PENDING_MS = 6 * 3600_000;

export interface PendingPay {
  id: string;
  /** clave del período que se está pagando */
  period: string;
  at: number;
}

export const noticeId = (fixedId: string) => `fixed:${fixedId}`;

/** El módulo nativo solo está en los dev builds/APKs armados después de sumarlo: sin él, no se abre nada */
const launcher = () => requireOptionalNativeModule<{ openApplication(pkg: string): void }>('ExpoIntentLauncher');

/** Abre la app por su paquete (Android); false si no está instalada (o este build no puede abrir apps) */
function openByPackage(pkg: string): boolean {
  try {
    const m = launcher();
    if (!m) return false;
    m.openApplication(pkg);
    return true;
  } catch {
    return false;
  }
}

/** iOS no abre apps por paquete: se prueba su URL scheme (declarado en LSApplicationQueriesSchemes) */
async function openByScheme(schemes: string[]): Promise<boolean> {
  const url = await firstOpenable(schemes, (u) => Linking.canOpenURL(u));
  if (!url) return false;
  return Linking.openURL(url).then(
    () => true,
    () => false,
  );
}

const openApp = (app: PayApp): Promise<boolean> =>
  Platform.OS === 'ios' ? openByScheme(app.ios) : Promise.resolve(app.pkg ? openByPackage(app.pkg) : false);

/** "transferí $350.000 a depto.casa.mp"; los de monto variable van sin monto (GM-11) */
export const payText = (f: Pick<Fixed, 'amount' | 'alias' | 'variable'>) =>
  f.variable
    ? f.alias
      ? t('money.fixed.transferTo', { alias: f.alias })
      : t('money.fixed.variableAmount')
    : f.alias
      ? t('money.fixed.transferAmountTo', { amount: money(f.amount), alias: f.alias })
      : t('money.fixed.transfer', { amount: money(f.amount) });

/** Aviso que no se puede deslizar, en el canal de siempre, hasta que diga si lo pagó */
async function showNotice(f: Fixed) {
  if (!(await ensurePermission(true))) return;
  if (Platform.OS === 'android')
    // mismo canal que los demás avisos (crearlo de nuevo con los mismos datos no cambia nada)
    await Notifications.setNotificationChannelAsync(CHANNEL, { name: t('common.channelName'), importance: Notifications.AndroidImportance.DEFAULT, showBadge: false });
  await Notifications.scheduleNotificationAsync({
    identifier: noticeId(f.id),
    content: { title: t('money.fixed.noticeTitle', { name: f.name }), body: payText(f), sticky: true, data: { url: '/girl-math' } },
    trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
  });
}

export type PayResult = { opened: true } | { opened: false; reason: 'missing' | 'none'; appLabel: string | null };

/** Copia el alias, deja el aviso, abre la app y recuerda que hay un pago en curso */
export async function startPayment(f: Fixed, period: string): Promise<PayResult> {
  if (f.alias) await Clipboard.setStringAsync(f.alias);
  // un solo pago en curso: si había otro fijo a medio pagar, se va su aviso
  const prev = getKvJson<PendingPay | null>(PENDING_KEY, null);
  if (prev && prev.id !== f.id) finishPayment(prev);
  await showNotice(f).catch((e) => console.warn('No se pudo dejar el aviso del pago', e));
  // recién después del permiso de avisos: ese diálogo también hace "volver a rem"
  setKv(PENDING_KEY, JSON.stringify({ id: f.id, period, at: Date.now() } satisfies PendingPay));
  const app = payApp(f.pay_app);
  if (!app?.pkg) return { opened: false, reason: 'none', appLabel: app ? appLabel(app) : null };
  return (await openApp(app)) ? { opened: true } : { opened: false, reason: 'missing', appLabel: appLabel(app) };
}

/** Volver antes de esto no cuenta (la app todavía se estaba abriendo) */
const MIN_AWAY_MS = 2000;

/** El pago en curso, si es momento de preguntar (ni recién empezado ni de hace horas: ese se olvida y saca su aviso) */
export function pendingPayment(now = Date.now()): PendingPay | null {
  const raw = getKvJson<(PendingPay & { month?: string }) | null>(PENDING_KEY, null);
  if (!raw) return null;
  // los guardados antes de v3.16 decían `month` ('YYYY-MM' = clave del período mensual)
  const p: PendingPay = { id: raw.id, period: raw.period ?? raw.month ?? '', at: raw.at };
  if (now - p.at >= PENDING_MS) {
    finishPayment(p);
    return null;
  }
  return now - p.at >= MIN_AWAY_MS ? p : null;
}

/** Ya respondió (o se canceló): se olvida el pago en curso y se saca el aviso fijo */
export function finishPayment(p: PendingPay) {
  setKv(PENDING_KEY, 'null');
  Notifications.dismissNotificationAsync(noticeId(p.id)).catch(() => {});
}

/** Se marcó pagado a mano o se borró el fijo: fuera su aviso (y el pago en curso, si era de ese) */
export function dropPayment(fixedId: string) {
  const p = getKvJson<PendingPay | null>(PENDING_KEY, null);
  if (p?.id === fixedId) setKv(PENDING_KEY, 'null');
  Notifications.dismissNotificationAsync(noticeId(fixedId)).catch(() => {});
}
