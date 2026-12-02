/* eslint-disable import/first -- el mock de expo-video tiene que ir antes de los imports */
jest.mock('expo-video', () => ({ useVideoPlayer: jest.fn(), VideoView: () => null }));

import { seedsFor } from '../cycle/phases';
import { cleanText, enrich, formatCount, parseCount, token, type SyndTweet } from '../brainrot/x/syndication';
import { applyToggle } from '../brainrot/x/TweetCard';
import type { Tweet } from '../brainrot/x/types';
import video from './fixtures/synd-video.json';

const scraped: Tweet = {
  id: '1585341984679469056',
  url: 'https://x.com/elonmusk/status/1585341984679469056',
  name: 'E',
  handle: 'elonmusk',
  avatar: null,
  text: 'texto de la página',
  time: null,
  media: [],
  hasVideo: false,
  social: 'Amiga reposteó',
  replies: '',
  retweets: '',
  likes: '',
  liked: true,
  retweeted: false,
};

describe('datos públicos de X', () => {
  it('token con la fórmula de los embeds', () => {
    expect(token('1585341984679469056')).toMatch(/^[a-z1-9]+$/);
  });

  it('suma fotos, contadores y texto sin pisar lo de la sesión', () => {
    const t = enrich(scraped, video as unknown as SyndTweet);
    expect(t.media[0]).toContain('pbs.twimg.com');
    expect(t.mediaRatios?.[0]).toBeCloseTo(1920 / 1080);
    expect(t.hasVideo).toBe(true);
    expect(t.likeCount).toBe(1218776);
    expect(t.text).toBe('Entering Twitter HQ – let that sink in!');
    expect(t.liked).toBe(true);
    expect(t.social).toBe('Amiga reposteó');
    expect(t.enriched).toBe(true);
  });

  it('arma el tweet citado', () => {
    const q = { ...(video as unknown as SyndTweet), id_str: '9', user: { name: 'Sol', screen_name: 'sol' } };
    const t = enrich(scraped, { ...(video as unknown as SyndTweet), quoted_tweet: q });
    expect(t.quoted).toMatchObject({ id: '9', handle: 'sol', url: 'https://x.com/sol/status/9' });
  });

  it('sin datos públicos queda lo leído', () => {
    expect(enrich(scraped, null)).toBe(scraped);
  });

  it('limpia links t.co', () => {
    expect(
      cleanText({ id_str: '1', text: 'mirá https://t.co/a', entities: { urls: [{ url: 'https://t.co/a', display_url: 'rem.app', expanded_url: '' }] } }),
    ).toBe('mirá rem.app');
  });

  it('contadores en castellano', () => {
    expect(formatCount(0)).toBe('');
    expect(formatCount(950)).toBe('950');
    expect(formatCount(1200)).toBe('1,2 mil');
    expect(formatCount(1000)).toBe('1 mil');
    expect(formatCount(12500)).toBe('12 mil');
    expect(formatCount(3_400_000)).toBe('3,4 M');
  });

  it('lee contadores de X', () => {
    expect(parseCount('1234 Me gusta. Me gusta')).toBe(1234);
    expect(parseCount('1.234')).toBe(1234);
    expect(parseCount('1,2 mil')).toBe(1200);
    expect(parseCount('')).toBeUndefined();
  });

  it('like optimista suma y resta sobre el número', () => {
    const t = { ...scraped, liked: false, likeCount: 9 };
    expect(applyToggle(t, 'like')).toMatchObject({ liked: true, likeCount: 10 });
    expect(applyToggle({ ...t, liked: true }, 'unlike')).toMatchObject({ liked: false, likeCount: 8 });
    expect(applyToggle({ ...t, likeCount: undefined }, 'like').likeCount).toBeUndefined();
  });

  it('guardar no toca los contadores', () => {
    const t = { ...scraped, liked: false, likeCount: 9, retweetCount: 2 };
    expect(applyToggle(t, 'bookmark')).toMatchObject({ bookmarked: true, likeCount: 9, retweetCount: 2 });
    expect(applyToggle({ ...t, bookmarked: true }, 'unbookmark').bookmarked).toBe(false);
  });
});

describe('ciclo de semillas', () => {
  it('lino + calabaza en la primera mitad, girasol + sésamo en la segunda', () => {
    expect(seedsFor('menstrual')).toEqual(['lino', 'calabaza']);
    expect(seedsFor('folicular')).toEqual(['lino', 'calabaza']);
    expect(seedsFor('ovular')).toEqual(['girasol', 'sésamo']);
    expect(seedsFor('lutea')).toEqual(['girasol', 'sésamo']);
  });
});
