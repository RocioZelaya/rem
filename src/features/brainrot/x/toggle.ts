import type { Tweet, XToggle } from './types';

/** Aplica un like/RT/guardado localmente (optimista) mientras X lo confirma */
export function applyToggle(t: Tweet, action: XToggle): Tweet {
  if (action === 'bookmark' || action === 'unbookmark') return { ...t, bookmarked: action === 'bookmark' };
  const plus = action === 'like' || action === 'retweet' ? 1 : -1;
  const bump = (n: number | undefined) => (n === undefined ? undefined : Math.max(0, n + plus));
  if (action === 'like' || action === 'unlike') return { ...t, liked: plus > 0, likeCount: bump(t.likeCount) };
  return { ...t, retweeted: plus > 0, retweetCount: bump(t.retweetCount) };
}
