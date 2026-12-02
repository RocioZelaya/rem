import { appendEntries, forStore, retweetLabel } from '../brainrot/x/profile';
import { bottomCursor, parseUserTweets, withCursor } from '../brainrot/x/timeline';
import type { Tweet } from '../brainrot/x/types';

jest.mock('@/db', () => ({ getKv: () => null, setKv: () => {}, useQuery: () => null }));

const user = (handle: string, name = handle.toUpperCase()) => ({ user_results: { result: { core: { name, screen_name: handle } } } });
const tw = (id: string, handle = 'rem') => ({ __typename: 'Tweet', rest_id: id, core: user(handle), legacy: { full_text: `tweet ${id}` } });
const rt = (id: string, by: string, original: ReturnType<typeof tw>) => ({
  __typename: 'Tweet',
  rest_id: id,
  core: user(by),
  legacy: { full_text: 'RT', retweeted_status_result: { result: original } },
});
const item = (result: unknown) => ({ content: { itemContent: { itemType: 'TimelineTweet', tweet_results: { result } } } });
const cursor = (type: 'Top' | 'Bottom', value: string) => ({ content: { entryType: 'TimelineTimelineCursor', cursorType: type, value } });
const page = (instructions: unknown[]) => ({ data: { user: { result: { timeline: { timeline: { instructions } } } } } });

describe('perfil de X: tweets y retweets (X-11, X-19)', () => {
  const json = page([
    { type: 'TimelinePinEntry', entry: item(tw('p')) },
    { type: 'TimelineAddEntries', entries: [item(tw('1')), item(rt('9', 'rem', tw('2', 'otra'))), cursor('Top', 'arriba'), cursor('Bottom', 'abajo-1')] },
  ]);

  it('trae los retweets con el tweet original y quién lo retwitteó, el fijado primero', () => {
    const r = parseUserTweets(json);
    expect(r.pinnedId).toBe('p');
    expect(r.tweets.map((t) => t.id)).toEqual(['p', '1', '2']);
    const original = r.tweets[2];
    expect(original).toMatchObject({ handle: 'otra', text: 'tweet 2', retweetedBy: 'rem' });
    expect(r.tweets[1].retweetedBy).toBeNull();
  });

  it('lee el cursor de abajo para pedir la página siguiente', () => {
    expect(parseUserTweets(json).cursor).toBe('abajo-1');
    // en las páginas siguientes X lo manda en un TimelineReplaceEntry
    expect(bottomCursor([{ type: 'TimelineReplaceEntry', entry: cursor('Bottom', 'abajo-2') }])).toBe('abajo-2');
    expect(bottomCursor([{ entries: [cursor('Top', 'x')] }])).toBeNull();
  });

  it('arma el pedido de la página siguiente cambiando solo el cursor', () => {
    const vars = encodeURIComponent(JSON.stringify({ userId: '42', count: 20 }));
    const url = `https://x.com/i/api/graphql/abc/UserTweets?variables=${vars}&features=%7B%22a%22%3Atrue%7D`;
    const next = withCursor(url, 'abajo-1');
    const params = new URLSearchParams(next.split('?')[1]);
    expect(JSON.parse(params.get('variables')!)).toEqual({ userId: '42', count: 20, cursor: 'abajo-1' });
    expect(params.get('features')).toBe('{"a":true}');
    expect(next.startsWith('https://x.com/i/api/graphql/abc/UserTweets?')).toBe(true);
  });

  it('suma páginas sin repetir y conserva quién retwitteó', () => {
    const first = parseUserTweets(json).tweets;
    let list = appendEntries([], first);
    const second = parseUserTweets(page([{ entries: [item(tw('p')), item(tw('3'))] }])).tweets;
    list = appendEntries(list, second);
    expect(list).toEqual([
      { id: 'p', rtBy: null },
      { id: '1', rtBy: null },
      { id: '2', rtBy: 'rem' },
      { id: '3', rtBy: null },
    ]);
  });

  it('etiqueta los retweets: "retwitteaste" en tu perfil, el nombre en el de otra persona', () => {
    const e = { id: '2', rtBy: 'Rem' };
    expect(retweetLabel(e, { handle: 'rem', name: 'REM' }, true)).toBe('retwitteaste');
    expect(retweetLabel(e, { handle: 'rem', name: 'REM' }, false)).toBe('REM retwitteó');
    expect(retweetLabel(e, { handle: 'rem' }, false)).toBe('@rem retwitteó');
    expect(retweetLabel({ id: '1', rtBy: null }, { handle: 'rem' }, true)).toBeNull();
  });

  it('lo leído en un perfil no pisa la etiqueta del feed', () => {
    const fromProfile = parseUserTweets(json).tweets[2];
    const inFeed = { ...fromProfile, social: 'Fulana reposteó', retweetedBy: 'fulana' } as Tweet;
    expect(forStore(fromProfile, inFeed)).toMatchObject({ social: 'Fulana reposteó', retweetedBy: 'fulana', text: 'tweet 2' });
    expect(forStore(fromProfile, undefined)).toMatchObject({ social: null, retweetedBy: null });
  });
});
