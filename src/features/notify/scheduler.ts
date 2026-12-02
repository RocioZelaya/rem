import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { periods, signs } from '@/db/cycle';
import { daily, meds } from '@/db/daily';
import { events } from '@/db/events';
import { fridgle } from '@/db/fridgle';
import { notes } from '@/db/notes';
import { plants } from '@/db/plants';
import { predict } from '@/features/cycle/predict';
import { getPlace, getWeather } from '@/features/plants/place';
import { plantStatus } from '@/features/plants/status';
import { t } from '@/i18n';
import { addDaysKey, dayKey } from '@/lib/dates';
import { planNotifications, type PlanDailyGroup, type Planned } from './plan';
import { getPrefs } from './prefs';

/** Cuántos días para adelante se programan (se reprograma al abrir rem y en la tarea de fondo) */
const DAYS = 14;

export const CHANNEL = 'rem';
export const IG_CHANNEL = 'ig';

let channelsReady = false;
async function ensureChannels() {
  if (channelsReady || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL, { name: t('notify.channels.rem'), importance: Notifications.AndroidImportance.DEFAULT, showBadge: false });
  await Notifications.setNotificationChannelAsync(IG_CHANNEL, { name: t('notify.channels.ig'), importance: Notifications.AndroidImportance.HIGH, showBadge: false });
  channelsReady = true;
}

/** Pide permiso para notificar (Android 13+) si todavía no lo dio. Devuelve si quedó permitido */
export async function ensurePermission(ask = true): Promise<boolean> {
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  if (!ask || !cur.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Dailies de un día, agrupadas por hora de aviso: los remedios con la misma hora van juntos */
function dailiesOn(date: string, medTimes: Map<string, string | null>, noteTimes: Map<string, string | null>): PlanDailyGroup[] {
  const out: PlanDailyGroup[] = [];
  for (const g of daily.forDay(date)) {
    if (g.key === 'meds') {
      const byTime = new Map<string, string[]>();
      for (const e of g.entries) {
        const time = medTimes.get(e.id);
        if (!time || e.done) continue;
        byTime.set(time, [...(byTime.get(time) ?? []), e.label]);
      }
      for (const [time, pending] of byTime) out.push({ key: `meds:${time}`, title: t('notify.push.pills'), remindAt: time, pending });
    } else {
      out.push({ key: g.key, title: g.title ?? t('notify.push.list'), remindAt: noteTimes.get(g.key) ?? null, pending: g.entries.filter((e) => !e.done).map((e) => e.label) });
    }
  }
  return out;
}

/** Junta lo de la base y calcula los avisos de los próximos días (sin programar nada) */
export function currentPlan(now = new Date()): Planned[] {
  const prefs = getPrefs();
  const today = dayKey(now);
  const last = addDaysKey(today, DAYS - 1);

  const dailies: Record<string, PlanDailyGroup[]> = {};
  if (prefs.dailies.on) {
    const medTimes = new Map(meds.list().map((m) => [m.id, m.remind_at]));
    const noteTimes = new Map(notes.pinned().map((n) => [n.id, n.remind_at]));
    if ([...medTimes.values(), ...noteTimes.values()].some(Boolean))
      for (let d = 0; d < DAYS; d++) {
        const day = addDaysKey(today, d);
        dailies[day] = dailiesOn(day, medTimes, noteTimes);
      }
  }

  const plantsDue: Record<string, string[]> = {};
  if (prefs.plants.on) {
    const south = getPlace().lat < 0;
    const weather = getWeather();
    for (const p of plants.list()) {
      const st = plantStatus(p, today, south, weather);
      const day = st.due < today ? today : st.due;
      plantsDue[day] = [...(plantsDue[day] ?? []), p.name];
    }
  }

  let cycle: { nextPeriod: string; ovulation: string } | null = null;
  if (prefs.cycle.on) {
    const list = periods.list().map((p) => ({ start: p.start_date, end: p.end_date }));
    const pr = predict(list, today, signs.list());
    if (pr && pr.status !== 'none') cycle = { nextPeriod: pr.nextPeriod, ovulation: pr.ovulation };
  }

  const played = fridgle.on(today);
  return planNotifications({
    now,
    today,
    days: DAYS,
    prefs,
    events: prefs.calendar.on ? events.between(today, last) : [],
    dailies,
    fridglePlayedToday: !!played && (played.finalized || !!played.sentence),
    plantsDue,
    cycle,
  });
}

const signature = (p: Planned) => `${p.id}@${p.at}|${p.title}|${p.body}`;
let lastApplied: string | null = null;
let running = false;
let again = false;

/** Aplica el plan una vez: borra los avisos que sobran y agrega los que faltan */
async function applyPlan() {
  const plan = currentPlan();
  const sig = plan.map(signature).join('\n');
  if (sig === lastApplied) return;
  if (plan.length && !(await ensurePermission(false))) return;
  await ensureChannels();
  const want = new Map(plan.map((p) => [p.id, p]));
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const have = new Set<string>();
  for (const n of scheduled) {
    const data = n.content.data as { rem?: string } | undefined;
    if (!data?.rem) continue;
    const p = want.get(n.identifier);
    if (p && data.rem === signature(p)) have.add(n.identifier);
    else await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
  for (const p of plan) {
    if (have.has(p.id)) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: p.id,
      content: { title: p.title, body: p.body, data: { rem: signature(p), url: p.url } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.at, channelId: CHANNEL },
    });
  }
  lastApplied = sig;
}

/**
 * Deja programados exactamente los avisos del plan. Si nada cambió desde la última vez, no toca nada
 * (se llama seguido: cada escritura en la base). Si llega otro pedido mientras corre, se repite una vez al terminar.
 */
export async function rescheduleAll(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      await applyPlan().catch((e) => console.warn('No se pudieron programar los avisos', e));
    } while (again);
  } finally {
    running = false;
  }
}

/** Aviso inmediato (mensajes de Instagram) */
export async function notifyNow(n: { id: string; title: string; body: string; url: string }) {
  if (!(await ensurePermission(false))) return;
  await ensureChannels();
  await Notifications.scheduleNotificationAsync({
    identifier: n.id,
    content: { title: n.title, body: n.body, data: { url: n.url } },
    trigger: Platform.OS === 'android' ? { channelId: IG_CHANNEL } : null,
  });
}
