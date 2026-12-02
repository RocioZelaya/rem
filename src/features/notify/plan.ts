import { t } from '@/i18n';
import { addDaysKey, fromKey } from '@/lib/dates';
import type { NotifyPrefs } from './prefs';

/**
 * Qué avisos programar, calculado sin tocar nada (se prueba con jest).
 * El programador (scheduler.ts) junta los datos de la base y aplica esto con expo-notifications.
 */

export interface Planned {
  /** estable: el mismo aviso tiene siempre el mismo id (así se puede comparar si cambió algo) */
  id: string;
  at: number;
  title: string;
  body: string;
  /** pantalla que abre al tocarla */
  url: string;
}

/**
 * Pantallas que ya no existen y adónde se fueron: avisos programados antes del cambio
 * siguen guardando la url vieja (plantas pasó a la agenda).
 */
const MOVED: Record<string, string> = { '/plantas': '/' };

/** Adónde lleva tocar un aviso con esta url */
export const routeFor = (url: string) => MOVED[url.split('?')[0]] ?? url;

export interface PlanEvent {
  id: string;
  title: string;
  kind: 'evento' | 'cita';
  /** día de la ocurrencia */
  on: string;
  time: string | null;
  remind: number | null;
}

export interface PlanDailyGroup {
  key: string;
  /** "pastillas" o el nombre de la checklist */
  title: string;
  remindAt: string | null;
  /** lo que falta tachar ese día */
  pending: string[];
}

export interface PlanInput {
  now: Date;
  /** primer día que se mira (hoy) */
  today: string;
  /** cuántos días para adelante se programan */
  days: number;
  prefs: NotifyPrefs;
  events: PlanEvent[];
  /** dailies de cada día de la ventana */
  dailies: Record<string, PlanDailyGroup[]>;
  /** ya está el poema de hoy */
  fridglePlayedToday: boolean;
  /** plantas por día en que toca regarlas (las atrasadas, en hoy) */
  plantsDue: Record<string, string[]>;
  /** null sin datos del ciclo */
  cycle: { nextPeriod: string; ovulation: string } | null;
}

/** Tope de avisos programados a la vez (Android aguanta ~500 alarmas por app; con esto sobra) */
export const MAX_PLANNED = 60;

/** Las de todo el día avisan a esta hora */
const ALL_DAY_AT = '09:00';
const CYCLE_AT = '10:00';

/** Un día y una hora ("HH:mm") como instante local */
export function at(day: string, time: string): number {
  const [h, m] = time.split(':').map(Number);
  const d = fromKey(day);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

const list = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : t('notify.push.listLast', { rest: names.slice(0, -1).join(', '), last: names[names.length - 1] });

/** "mañana", "en 30 min · 15:00"… según el aviso del evento */
function eventLead(e: PlanEvent & { remind: number }): string {
  if (!e.time) return e.remind >= 1440 ? t('notify.push.leadTomorrow') : t('notify.push.leadToday');
  if (e.remind === 0) return t('notify.push.leadNow');
  if (e.remind >= 1440) return t('notify.push.leadTomorrowAt', { time: e.time });
  if (e.remind >= 60) return t('notify.push.leadInHour', { time: e.time });
  return t('notify.push.leadInMin', { min: e.remind, time: e.time });
}

function periodBody(before: number): string {
  if (before === 0) return t('notify.push.periodToday');
  if (before === 1) return t('notify.push.periodTomorrow');
  return t('notify.push.periodInDays', { days: before });
}

export function planNotifications(i: PlanInput): Planned[] {
  const out: Planned[] = [];
  const window = Array.from({ length: i.days }, (_, n) => addDaysKey(i.today, n));
  const last = window[window.length - 1];

  if (i.prefs.fridgle.on)
    for (const day of window) {
      if (day === i.today && i.fridglePlayedToday) continue;
      out.push({ id: `fridgle:${day}`, at: at(day, i.prefs.fridgle.at), title: t('notify.push.fridgleTitle'), body: t('notify.push.fridgleBody'), url: '/fridgle' });
    }

  if (i.prefs.calendar.on)
    for (const e of i.events) {
      if (e.remind === null || e.on < i.today || e.on > last) continue;
      const when = e.time ? at(e.on, e.time) - e.remind * 60000 : at(e.remind >= 1440 ? addDaysKey(e.on, -1) : e.on, ALL_DAY_AT);
      const kind = e.kind === 'cita' ? t('notify.push.kindCita') : t('notify.push.kindEvento');
      out.push({ id: `event:${e.id}:${e.on}`, at: when, title: e.title, body: t('notify.push.eventBody', { kind, lead: eventLead({ ...e, remind: e.remind }) }), url: `/` });
    }

  if (i.prefs.dailies.on)
    for (const day of window)
      for (const g of i.dailies[day] ?? []) {
        if (!g.remindAt || g.pending.length === 0) continue;
        out.push({ id: `daily:${g.key}:${day}`, at: at(day, g.remindAt), title: g.title, body: t('notify.push.dailyBody', { list: list(g.pending) }), url: '/' });
      }

  if (i.prefs.plants.on)
    for (const day of window) {
      const names = i.plantsDue[day] ?? [];
      if (names.length) out.push({ id: `plants:${day}`, at: at(day, i.prefs.plants.at), title: t('notify.push.plantsTitle'), body: t('notify.push.plantsBody', { names: list(names) }), url: '/' });
    }

  if (i.prefs.cycle.on && i.cycle) {
    const before = i.prefs.cycle.daysBefore;
    const warn = addDaysKey(i.cycle.nextPeriod, -before);
    out.push({
      id: `period:${i.cycle.nextPeriod}`,
      at: at(warn, CYCLE_AT),
      title: t('notify.push.cycleTitle'),
      body: periodBody(before),
      url: '/fases',
    });
    if (i.prefs.cycle.ovulation)
      out.push({ id: `ovulation:${i.cycle.ovulation}`, at: at(i.cycle.ovulation, CYCLE_AT), title: t('notify.push.cycleTitle'), body: t('notify.push.ovulation'), url: '/fases' });
  }

  const now = i.now.getTime();
  return out
    .filter((p) => p.at > now)
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_PLANNED);
}
