import { t } from '@/i18n';
import { sameHandle } from './account';
import type { Tweet } from './types';

/** Un renglón de la lista de un perfil: el tweet (original) y quién lo retwitteó, si fue un retweet */
export interface ProfileEntry {
  id: string;
  rtBy: string | null;
}

/** Suma una página a la lista sin repetir tweets (el fijado vuelve a venir en algunas páginas) */
export function appendEntries(prev: ProfileEntry[], tweets: Tweet[]): ProfileEntry[] {
  const seen = new Set(prev.map((e) => e.id));
  const out = [...prev];
  for (const t of tweets) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push({ id: t.id, rtBy: t.retweetedBy ?? null });
  }
  return out;
}

/** Etiqueta de un retweet en un perfil: "retwitteaste" en el tuyo, "Fulana retwitteó" en el de otra persona */
export function retweetLabel(entry: ProfileEntry, owner: { handle: string; name?: string | null }, mine: boolean): string | null {
  if (!entry.rtBy) return null;
  if (sameHandle(entry.rtBy, owner.handle)) return mine ? t('x.profile.youRetweeted') : t('x.profile.retweeted', { name: owner.name || '@' + owner.handle });
  return t('x.profile.retweeted', { name: `@${entry.rtBy}` });
}

/**
 * Cómo se guarda en memoria un tweet leído de un perfil: la etiqueta de retweet es de esa lista,
 * así que no pisa la que tenía en el feed ("Fulana reposteó").
 */
export const forStore = (t: Tweet, known: Tweet | undefined): Tweet => ({
  ...t,
  social: known ? known.social : null,
  retweetedBy: known ? (known.retweetedBy ?? null) : null,
});
