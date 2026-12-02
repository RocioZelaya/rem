import { agoLabel, bubbleReactions, isUnread, photoRemainingMs, stampLabel, timeline, type IgMessage, type IgThreadDetail } from '../brainrot/ig/inbox';
import { parseUser, parseUserTweets, threadTree } from '../brainrot/x/timeline';
import type { Tweet } from '../brainrot/x/types';

jest.mock('@/db', () => ({ getKvJson: jest.fn((_k: string, f: unknown) => f), setKv: jest.fn() }));

const msg = (id: string, at: number, p: Partial<IgMessage>): IgMessage => ({
  id,
  at,
  from: 'ana',
  user: 'ana',
  mine: false,
  text: '',
  kind: 'text',
  media: null,
  ratio: null,
  author: null,
  code: null,
  reactions: [],
  ...p,
});

describe('chat de instagram', () => {
  const NOW = new Date(2026, 9, 31, 20, 0).getTime();
  const min = 60000;

  it('pone fechas cuando pasa más de una hora y muestra el nombre cuando cambia quien habla o comparte un reel', () => {
    const t0 = NOW - 5 * 60 * min;
    const d: IgThreadDetail = {
      title: 'grupo',
      handle: '',
      fbid: '1',
      me: 'me',
      older: null,
      canSend: true,
      messages: [
        msg('a', t0, { text: 'hola' }),
        msg('b', t0 + min, { kind: 'clip', code: 'x', media: 'x' }),
        msg('c', t0 + 2 * min, { mine: true, user: 'yo', text: 'jaja' }),
        msg('d', t0 + 3 * min, { user: 'sol', text: 'ey' }),
        msg('e', t0 + 3 * 60 * min, { user: 'sol', text: 'volví' }),
      ],
    };
    const rows = timeline(d, NOW);
    expect(rows.map((r) => r.kind)).toEqual(['stamp', 'msg', 'msg', 'msg', 'msg', 'stamp', 'msg']);
    expect(rows.flatMap((r) => (r.kind === 'msg' ? [r.showName] : []))).toEqual([true, true, false, true, true]);
    expect(rows[0]).toMatchObject({ kind: 'stamp', t: 'hoy 15:00' });
  });

  it('escribe fechas y tiempos cortos', () => {
    expect(stampLabel(NOW - 22 * 60 * min, NOW)).toBe('ayer 22:00');
    expect(stampLabel(new Date(2026, 9, 2, 9, 5).getTime(), NOW)).toBe('vie 2 oct 9:05');
    expect(stampLabel(new Date(2025, 11, 24, 23, 0).getTime(), NOW)).toBe('mié 24 dic 2025 23:00');
    expect(agoLabel(NOW - 30 * 1000, NOW)).toBe('ahora');
    expect(agoLabel(NOW - 5 * min, NOW)).toBe('5 min');
    expect(agoLabel(NOW - 3 * 60 * min, NOW)).toBe('3 h');
    expect(agoLabel(NOW - 15 * 24 * 60 * min, NOW)).toBe('2 sem');
  });

  it('una story pausada sigue desde donde quedó', () => {
    expect(photoRemainingMs(0)).toBe(5000);
    expect(photoRemainingMs(0.4)).toBe(3000);
    expect(photoRemainingMs(1.2)).toBe(0);
  });

  it('un chat deja de estar sin leer cuando lo viste en rem', () => {
    const t = { id: 'x', fbid: 'x', name: 'ana', preview: '', at: 120, lastMsgAt: 100, unread: true, avatar: null, group: false };
    expect(isUnread(t, {})).toBe(true);
    expect(isUnread(t, { x: 100 })).toBe(false);
    expect(isUnread({ ...t, at: 150, lastMsgAt: 150 }, { x: 100 })).toBe(true);
    // una reacción mueve la actividad pero no trae un mensaje nuevo: sigue leído
    expect(isUnread({ ...t, at: 200 }, { x: 100 })).toBe(false);
  });

  it('junta las reacciones de la página con la recién mandada sin repetir', () => {
    expect(bubbleReactions(['😂'], undefined)).toEqual(['😂']);
    expect(bubbleReactions(['❤️ 2'], '❤️')).toEqual(['❤️ 2']);
    expect(bubbleReactions(undefined, '😮')).toEqual(['😮']);
    expect(bubbleReactions(['😂'], '😮')).toEqual(['😂', '😮']);
    expect(bubbleReactions(['❤'], '❤️')).toEqual(['❤']);
  });
});

describe('respuestas de X en árbol', () => {
  const t = (id: string, inReplyToId: string | null): Tweet =>
    ({ id, inReplyToId, url: '', name: '', handle: id, avatar: null, text: '', time: null, media: [], hasVideo: false, social: null, replies: '', retweets: '', likes: '', liked: false, retweeted: false }) as Tweet;

  it('cuelga las respuestas de su respuesta', () => {
    const tree = threadTree('root', [t('a', 'root'), t('b', 'root'), t('a1', 'a'), t('a2', 'a1')]);
    expect(tree.map((n) => n.tweet.id)).toEqual(['a', 'b']);
    expect(tree[0].children[0].tweet.id).toBe('a1');
    expect(tree[0].children[0].children[0].tweet.id).toBe('a2');
  });
});

describe('perfil de X', () => {
  it('lee el formato nuevo (sin legacy)', () => {
    const u = parseUser({
      data: {
        user: {
          result: {
            core: { name: 'REM', screen_name: 'remildis' },
            avatar: { image_url: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' },
            profile_bio: { description: 'just a https://t.co/x', entities: { description: { urls: [{ url: 'https://t.co/x', display_url: 'girl.' }] } } },
            relationship_counts: { followers: 852, following: 89 },
            tweet_counts: { tweets: 65289 },
            banner: { image_url: 'https://pbs.twimg.com/profile_banners/1/2' },
            location: { location: '♡' },
          },
        },
      },
    })!;
    expect(u).toMatchObject({ handle: 'remildis', name: 'REM', bio: 'just a girl.', followers: 852, following: 89, posts: 65289, location: '♡' });
    expect(u.avatar).toContain('_400x400');
    expect(u.banner).toBe('https://pbs.twimg.com/profile_banners/1/2/1500x500');
  });

  it('el fijado va primero', () => {
    const tw = (id: string) => ({ __typename: 'Tweet', rest_id: id, core: { user_results: { result: { core: { name: 'R', screen_name: 'r' } } } }, legacy: { full_text: id } });
    const r = parseUserTweets({
      data: {
        user: {
          result: {
            timeline: {
              timeline: {
                instructions: [
                  { entry: { content: { itemContent: { itemType: 'TimelineTweet', socialContext: { contextType: 'Pin' }, tweet_results: { result: tw('p') } } } } },
                  { entries: [{ content: { itemContent: { itemType: 'TimelineTweet', tweet_results: { result: tw('1') } } } }] },
                ],
              },
            },
          },
        },
      },
    });
    expect(r.pinnedId).toBe('p');
    expect(r.tweets.map((x) => x.id)).toEqual(['p', '1']);
  });
});
