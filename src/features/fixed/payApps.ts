import { t } from '@/i18n';
import list from './payApps.json';

/*
 * Apps para pagar un fijo. Ninguna publica un link que abra la transferencia con alias y monto cargados,
 * así que todas usan el respaldo: copiar el alias, abrir la app (por su paquete en Android, por su URL scheme en iOS)
 * y dejar un aviso fijo. Paquetes y schemes también los lee `plugins/with-pay-app-queries.js` (hay que declararlos para abrirlas).
 */

export interface PayApp {
  key: string;
  label: string;
  /** paquete de Android (Google Play); null = "otro", no se abre ninguna app */
  pkg: string | null;
  /** URL schemes que puede tener la app en iOS ("mercadopago" → mercadopago://), en orden; vacío = no se abre */
  ios: string[];
}

export const PAY_APPS: PayApp[] = list;

/** Nombre que se muestra: las marcas tal cual; "otro" se traduce */
export const appLabel = (a: PayApp) => (a.key === 'otro' ? t('money.fixed.otherApp') : a.label);

export const payApp = (key: string | null | undefined): PayApp | null => PAY_APPS.find((a) => a.key === key) ?? null;

/** El primer scheme de iOS que se puede abrir (la app está instalada), o null */
export async function firstOpenable(schemes: string[], canOpen: (url: string) => Promise<boolean>): Promise<string | null> {
  for (const s of schemes) {
    const url = `${s}://`;
    if (await canOpen(url).catch(() => false)) return url;
  }
  return null;
}
