import { AppState } from 'react-native';
import { getKvJson, setKv } from '@/db';
import { t as tr } from '@/i18n';
import { pruneNotified } from '@/features/brainrot/ig/threadCache';
import { getPrefs } from './prefs';
import { notifyNow } from './scheduler';

/** Un chat con su último mensaje, venga de la bandeja de la app (GraphQL) o de la tarea de fondo (REST) */
export interface IgNotifyThread {
  /** id que abre /ig-chat; null si no se sabe (abre la tab de Instagram) */
  id: string | null;
  /** para no repetir el aviso: algo estable por chat */
  key: string;
  name: string;
  preview: string;
  lastMsgAt: number;
  /** sin leer y el último mensaje es de la otra persona */
  incoming: boolean;
}

const NOTIFIED = 'ig_notified';
const SEEN = 'ig_thread_seen';

/** El chat que está abierto ahora en rem (no avisa de ese) */
let openChat: string | null = null;
export const setOpenChat = (id: string | null) => {
  openChat = id;
};

/**
 * Lo avisado también se anota por nombre del chat: la bandeja REST no siempre trae el id que usa la app,
 * y así el mismo mensaje no avisa dos veces aunque llegue por las dos bandejas
 */
const byName = (t: IgNotifyThread) => `name:${t.name}`;
const notifiedAt = (t: IgNotifyThread, notified: Record<string, number>) => Math.max(notified[t.key] ?? 0, notified[byName(t)] ?? 0);

/** Qué chats merecen aviso: mensajes nuevos de otra persona que no viste en rem ni avisamos antes */
export function toNotify(list: IgNotifyThread[], notified: Record<string, number>, seen: Record<string, number>, open: string | null): IgNotifyThread[] {
  return list.filter((t) => t.incoming && !(t.id && t.id === open) && t.lastMsgAt > notifiedAt(t, notified) && t.lastMsgAt > (t.id ? (seen[t.id] ?? 0) : 0));
}

/**
 * Manda "nombre: mensaje" por cada chat con algo nuevo. La primera vez solo anota hasta dónde hay
 * (si no, al prender los avisos llegarían todos los chats sin leer de golpe).
 */
export async function notifyIgThreads(list: IgNotifyThread[]) {
  if (!getPrefs().ig.on || !list.length) return;
  const notified = getKvJson<Record<string, number> | null>(NOTIFIED, null);
  const next = { ...(notified ?? {}) };
  // con rem en segundo plano el chat que quedó abierto no se está mirando
  const open = AppState.currentState === 'active' ? openChat : null;
  const fresh = notified ? toNotify(list, notified, getKvJson<Record<string, number>>(SEEN, {}), open) : [];
  for (const t of list) {
    next[t.key] = Math.max(next[t.key] ?? 0, t.lastMsgAt);
    next[byName(t)] = Math.max(next[byName(t)] ?? 0, t.lastMsgAt);
  }
  // cada escritura relee las consultas de toda la app: solo si cambió algo
  if (!notified || JSON.stringify(next) !== JSON.stringify(notified)) setKv(NOTIFIED, JSON.stringify(next));
  for (const t of fresh.slice(0, 5))
    await notifyNow({
      id: `ig:${t.key}`,
      title: t.name,
      body: t.preview || tr('notify.push.igWrote'),
      url: t.id ? `/ig-chat?id=${encodeURIComponent(t.id)}&name=${encodeURIComponent(t.name)}` : '/brainrot',
    }).catch(() => {});
}

/**
 * Después de leer la bandeja entera (inbox.ts): lo avisado de chats que ya no están se olvida
 * (por id o por `name:<nombre>`); si no, crecía con cada chat que pasó alguna vez por la bandeja
 */
export function pruneIgNotified(ids: ReadonlySet<string>, names: ReadonlySet<string>) {
  const notified = getKvJson<Record<string, number> | null>(NOTIFIED, null);
  if (!notified) return;
  const kept = pruneNotified(notified, ids, names);
  if (kept) setKv(NOTIFIED, JSON.stringify(kept));
}

/** Al prender los avisos de IG se empieza de cero (no avisa lo viejo) */
export const resetIgNotified = () => setKv(NOTIFIED, '');
