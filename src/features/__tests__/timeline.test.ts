import { INTERCEPT, OPS } from '../brainrot/x/scripts';
import { mergePages, parseBookmarks, parseThread, parseTimeline, xDate } from '../brainrot/x/timeline';

const user = (name: string, handle: string, modern = false) =>
  modern
    ? { result: { core: { name, screen_name: handle }, avatar: { image_url: `https://pbs.twimg.com/profile_images/${handle}_normal.jpg` }, legacy: {} } }
    : { result: { legacy: { name, screen_name: handle, profile_image_url_https: `https://pbs.twimg.com/profile_images/${handle}_normal.jpg` } } };

const tweet = (id: string, extra: Record<string, unknown> = {}, legacy: Record<string, unknown> = {}) => ({
  __typename: 'Tweet',
  rest_id: id,
  core: { user_results: user('Lu', 'lu', true) },
  legacy: {
    full_text: `hola ${id} https://t.co/foto`,
    display_text_range: [0, 9 + id.length - 3],
    created_at: 'Sun Oct 25 14:05:00 +0000 2026',
    favorite_count: 12,
    retweet_count: 3,
    reply_count: 1,
    favorited: false,
    retweeted: false,
    entities: { media: [{ url: 'https://t.co/foto' }] },
    extended_entities: { media: [{ type: 'photo', media_url_https: `https://pbs.twimg.com/media/${id}.jpg`, original_info: { width: 1200, height: 900 } }] },
    ...legacy,
  },
  ...extra,
});

const entry = (result: unknown, promoted = false) => ({
  entryId: 'tweet-x',
  content: { itemContent: { itemType: 'TimelineTweet', tweet_results: { result }, ...(promoted ? { promotedMetadata: {} } : {}) } },
});

const home = {
  data: {
    home: {
      home_timeline_urt: {
        instructions: [
          {
            type: 'TimelineAddEntries',
            entries: [
              entry(tweet('101')),
              entry(tweet('999'), true),
              entry({
                __typename: 'Tweet',
                rest_id: '102',
                core: { user_results: user('Amiga', 'amiga') },
                legacy: { full_text: 'RT', retweeted_status_result: { result: tweet('50', {}, { favorited: true }) } },
              }),
              entry({ __typename: 'TweetWithVisibilityResults', tweet: tweet('103', { quoted_status_result: { result: tweet('7') } }) }),
              {
                entryId: 'home-conversation-1',
                content: { items: [{ item: { itemContent: { itemType: 'TimelineTweet', tweet_results: { result: tweet('104') } } } }] },
              },
            ],
          },
        ],
      },
    },
  },
};

describe('timeline de x.com (JSON)', () => {
  const list = parseTimeline(home);

  it('trae tweets en orden, sin publicidad, con módulos de conversación', () => {
    expect(list.map((t) => t.id)).toEqual(['101', '50', '103', '104']);
  });

  it('fotos con tamaño, contadores y texto limpio', () => {
    const t = list[0];
    expect(t.media).toEqual(['https://pbs.twimg.com/media/101.jpg?name=medium']);
    expect(t.mediaRatios?.[0]).toBeCloseTo(1200 / 900);
    expect(t).toMatchObject({ likeCount: 12, retweetCount: 3, replyCount: 1, handle: 'lu', name: 'Lu', text: 'hola 101' });
    expect(t.avatar).toContain('profile_images/lu');
    expect(t.time).toBe('2026-10-25T14:05:00.000Z');
  });

  it('repost: el original con quién lo reposteó y tu like', () => {
    expect(list[1]).toMatchObject({ id: '50', social: 'Amiga reposteó', liked: true });
  });

  it('cita dentro de un tweet con visibilidad limitada', () => {
    expect(list[2].quoted).toMatchObject({ id: '7', handle: 'lu', media: ['https://pbs.twimg.com/media/7.jpg?name=medium'] });
  });

  it('hilo: el tweet y sus respuestas', () => {
    const thread = { data: { threaded_conversation_with_injections_v2: { instructions: [{ entries: [entry(tweet('1')), entry(tweet('2'))] }] } } };
    const r = parseThread(thread, '1');
    expect(r.tweet?.id).toBe('1');
    expect(r.replies.map((t) => t.id)).toEqual(['2']);
  });

  it('páginas sin repetidos y fechas raras', () => {
    expect(mergePages([list, list]).length).toBe(list.length);
    expect(xDate('cualquier cosa')).toBeNull();
  });

  it('el script que escucha a x.com reconoce las direcciones correctas (vieja y api.x.com)', () => {
    const re = /var OP = (\/.*\/);/.exec(INTERCEPT)!;
    const OP = eval(re[1]) as RegExp;
    const op = (u: string) => OP.exec(u)?.[1];
    expect(op('https://x.com/i/api/graphql/abc123/HomeTimeline?variables=%7B%7D')).toBe('HomeTimeline');
    expect(op('https://x.com/i/api/graphql/abc123/HomeLatestTimeline')).toBe('HomeLatestTimeline');
    expect(op('https://api.x.com/graphql/-8Fbk63ezry0g8WUckEBXQ/HomeTimeline')).toBe('HomeTimeline');
    expect(op('https://api.x.com/graphql/xxvq0WfvQVW3V2bHqG84RA/TweetDetail?x=1')).toBe('TweetDetail');
    expect(op('https://api.x.com/1.1/graphql/viewer_context.json')).toBeUndefined();
    // la familia de cada operación (X les cambia el nombre)
    expect(OPS.home.test('HomeLatestTimelineQuery')).toBe(true);
    expect(OPS.bookmarks.test('Bookmarks')).toBe(true);
    expect(OPS.bookmarks.test('BookmarkTimeline')).toBe(true);
    expect(OPS.bookmarks.test('BookmarkAdd')).toBe(false);
    expect(OPS.userTweets.test('UserOriginalsTimeline')).toBe(true);
    expect(OPS.userTweets.test('UserRepostsTimeline')).toBe(true);
    expect(OPS.userTweets.test('UserByScreenName')).toBe(false);
    expect(OPS.user.test('UserByScreenName')).toBe(true);
  });

  it('guardados: lee la lista y marca cada tweet como guardado', () => {
    const json = {
      data: {
        bookmark_timeline_v2: {
          timeline: { instructions: [{ type: 'TimelineAddEntries', entries: [entry(tweet('70', {}, { bookmarked: true })), entry(tweet('71', {}, { bookmarked: true }))] }] },
        },
      },
    };
    const list = parseBookmarks(json);
    expect(list.map((t) => t.id)).toEqual(['70', '71']);
    expect(list.every((t) => t.bookmarked)).toBe(true);
    expect(parseBookmarks({})).toEqual([]);
  });
});

describe('videos de X', () => {
  const { bestMp4 } = jest.requireActual('../brainrot/x/timeline') as typeof import('../brainrot/x/timeline');
  it('elige el MP4 más grande que no pase ~1 Mbps', () => {
    const v = [
      { content_type: 'application/x-mpegURL', url: 'm3u8' },
      { content_type: 'video/mp4', bitrate: 256000, url: 'low' },
      { content_type: 'video/mp4', bitrate: 832000, url: 'mid' },
      { content_type: 'video/mp4', bitrate: 2176000, url: 'high' },
    ];
    expect(bestMp4(v)).toBe('mid');
    expect(bestMp4([{ content_type: 'video/mp4', bitrate: 0, url: 'gif' }])).toBe('gif');
    expect(bestMp4([{ content_type: 'video/mp4', bitrate: 5000000, url: 'only' }])).toBe('only');
    expect(bestMp4(undefined)).toBeNull();
  });
});
