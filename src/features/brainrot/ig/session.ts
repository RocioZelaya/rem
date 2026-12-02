import { getKvJson, setKv, useQuery } from '@/db';

/** Cuenta de instagram.com con la sesión abierta adentro de rem (para la API interna) */
export interface IgWebAccount {
  userId: string;
  username: string;
}

const KEY = 'ig_web_account';

export const getIgWeb = () => getKvJson<IgWebAccount | null>(KEY, null);
export const saveIgWeb = (a: IgWebAccount | null) => setKv(KEY, a ? JSON.stringify(a) : '');
export const useIgWeb = () => useQuery(getIgWeb);

/** App ID que manda instagram.com en sus propios pedidos */
export const IG_APP_ID = '936619743392459';
