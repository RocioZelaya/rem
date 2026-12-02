import list from '@/data/quests.json';
import { getKv, setKv, useQuery } from '@/db';
import { msg, t } from '@/i18n';
import { addDaysKey } from '@/lib/dates';
import { seeded } from '@/lib/random';

export interface Quest {
  text: string;
  time: string;
  weather: 'any' | 'sun' | 'rain';
}

/** El JSON guarda lo que no es texto (minutos y clima); el texto de cada quest está en el i18n, mismo orden */
const QUESTS = list as { minutes: number; weather: Quest['weather'] }[];

function questAt(i: number): Quest {
  const q = QUESTS[i];
  return { text: msg().cycle.questList[i] ?? '', time: t('cycle.quest.minutes', { n: q.minutes }), weather: q.weather };
}

/** Índice determinístico para una fecha (la misma quest todo el día) */
export function questIndexFor(date: string, reroll = 0, total = QUESTS.length): number {
  const i = Math.floor(seeded(`${date}#${reroll}`)() * total);
  if (reroll === 0 || total < 2) return i;
  // "otra" siempre cambia (QST-02): si saliera la misma que antes, pasa a la siguiente
  const prev = questIndexFor(date, reroll - 1, total);
  return i === prev ? (i + 1) % total : i;
}

const rerollKey = (date: string) => `quest_reroll:${date}`;

export function questFor(date: string): { quest: Quest; reroll: number } {
  const reroll = Number(getKv(rerollKey(date)) ?? 0);
  return { quest: questAt(questIndexFor(date, reroll)), reroll };
}

export const rerollQuest = (date: string) => setKv(rerollKey(date), String(Number(getKv(rerollKey(date)) ?? 0) + 1));

/** Días seguidos con quest hecha, contando desde hoy (o ayer si hoy todavía no) */
export function questStreak(today: string, doneDates: Set<string>): number {
  let day = doneDates.has(today) ? today : addDaysKey(today, -1);
  let n = 0;
  while (doneDates.has(day)) {
    n++;
    day = addDaysKey(day, -1);
  }
  return n;
}

/** La tarjeta se puede ocultar desde "secciones" (QST-05, NAV-02) */
const VISIBLE_KEY = 'quest_visible';
export const useQuestVisible = () => useQuery(() => getKv(VISIBLE_KEY) !== '0');
export const setQuestVisible = (on: boolean) => setKv(VISIBLE_KEY, on ? '1' : '0');
