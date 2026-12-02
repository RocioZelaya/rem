/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
// Que la bandeja y los chats de IG se actualicen solos (IG-02/03, v3.23): doc_id de la página con sus variables,
// lecturas que no pierden lo nuevo, precarga que no repite y la bandeja de los avisos que alimenta la lista
const mockKv = new Map<string, string>();
jest.mock('@/db', () => ({
  getKvJson: (k: string, d: unknown) => (mockKv.has(k) ? JSON.parse(mockKv.get(k)!) : d),
  setKv: (k: string, v: string) => mockKv.set(k, v),
  run: jest.fn(),
}));
jest.mock('@/features/notify/ig', () => ({ notifyIgThreads: jest.fn(() => Promise.resolve()) }));

import { gqlScript } from '../brainrot/ig/gql';
import type { IgApi } from '../brainrot/ig/IgBridge';
import { loadThread, mergeInboxPage, mergeThreads, sameInbox, useIgStore, type IgThread } from '../brainrot/ig/inbox';
import { parseInbox } from '../brainrot/ig/parse';

/* ---------- el pedido que corre adentro de instagram.com ---------- */

interface Sent {
  doc: string;
  variables: Record<string, unknown>;
}

/** Corre el script como si fuera la página: `modules` hace de window.require y `answers` de lo que contesta Instagram */
async function runGql(modules: Record<string, unknown>, answers: string[], variables: Record<string, unknown> = { thread_fbid: '1' }) {
  const sent: Sent[] = [];
  const replies: { status: number; text: string }[] = [];
  const window = {
    require: (name: string) => {
      if (!(name in modules)) throw new Error(`no está ${name}`);
      return modules[name];
    },
    ReactNativeWebView: { postMessage: (s: string) => replies.push(JSON.parse(s)) },
  };
  const document = { documentElement: { innerHTML: '' }, cookie: 'csrftoken=abc' };
  const fetch = jest.fn(async (_url: string, init: { body: string }) => {
    const body = new URLSearchParams(init.body);
    sent.push({ doc: body.get('doc_id')!, variables: JSON.parse(body.get('variables')!) });
    const text = answers[sent.length - 1] ?? '{"data":{"ok":1}}';
    return { status: 200, text: async () => text };
  });
  const script = gqlScript('call1', 'IGDThreadDetailQuery', variables);
  new Function('window', 'document', 'fetch', 'URLSearchParams', script)(window, document, fetch, URLSearchParams);
  for (let i = 0; i < 20 && !replies.length; i++) await new Promise((r) => setTimeout(r, 0));
  return { sent, replies };
}

const tokens = { DTSGInitialData: { token: 'd' }, LSD: { token: 'l' } };

describe('gqlScript', () => {
  it('con el doc_id de la página manda también sus variables provistas (la versión nueva pide una más)', async () => {
    const { sent, replies } = await runGql(
      {
        ...tokens,
        IGDThreadDetailQuery_instagramRelayOperation: '999',
        IGDThreadDetailQuery$Parameters: {
          params: { providedVariables: { __relay_internal__pv__IGDSafetyNoticesWebEnabledrelayprovider: { get: () => false }, __relay_internal__pv__Count: { get: () => 20 } } },
        },
      },
      ['{"data":{"get_slide_thread_nullable":{}}}'],
      { thread_fbid: '1', __relay_internal__pv__Count: 5 },
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].doc).toBe('999');
    expect(sent[0].variables).toEqual({ thread_fbid: '1', __relay_internal__pv__Count: 20, __relay_internal__pv__IGDSafetyNoticesWebEnabledrelayprovider: false });
    expect(replies[0]).toMatchObject({ igCall: 'call1', status: 200 });
  });

  it('si el doc_id de la página no acepta las variables, reintenta con el guardado en rem y sus variables', async () => {
    const { sent, replies } = await runGql({ ...tokens, IGDThreadDetailQuery_instagramRelayOperation: '999' }, [
      '{"errors":[{"message":"A server error missing_required_variable_value occured."}]}',
      '{"data":{"ok":1}}',
    ]);
    expect(sent.map((s) => s.doc)).toEqual(['999', '28998313686494898']);
    expect(sent[1].variables).toEqual({ thread_fbid: '1' });
    expect(JSON.parse(replies[0].text)).toEqual({ data: { ok: 1 } });
  });

  it('sin el doc_id en la página usa el guardado, una sola vez', async () => {
    const { sent } = await runGql(tokens, ['{"errors":[{"message":"missing_required_variable_value"}]}']);
    expect(sent.map((s) => s.doc)).toEqual(['28998313686494898']);
  });

  it('otros errores no se reintentan (un cambio no se manda dos veces)', async () => {
    const { sent, replies } = await runGql({ ...tokens, IGDThreadDetailQuery_instagramRelayOperation: '999' }, ['{"errors":[{"message":"rate limited"}]}']);
    expect(sent).toHaveLength(1);
    expect(replies[0].text).toContain('rate limited');
  });
});

/* ---------- bandeja ---------- */

const ME = '900';
const node = (id: string | undefined, at: number, body: string) => ({
  ...(id ? { message_id: id } : {}),
  timestamp_ms: String(at),
  sender_fbid: '100',
  sender: { name: 'ana', user_dict: { username: 'ana' } },
  text_body: body,
  content: { __typename: 'SlideMessageText', text_body: body },
});
const inboxJson = (nodes: object[]) => ({
  data: {
    get_slide_mailbox_for_iris_subscription: {
      threads_by_folder: {
        edges: [{ node: { as_ig_direct_thread: { thread_key: 't1', id: 'f1', last_activity_timestamp_ms: '3000', viewer: { interop_messaging_user_fbid: ME }, users: [{ username: 'ana' }], slide_messages: { edges: nodes.map((n) => ({ node: n })) } } } }],
      },
    },
  },
});

describe('lastMsgAt de la bandeja', () => {
  it('se compara con el último mensaje con id (los que guarda el chat): si no, la precarga repetía cada minuto', () => {
    const [t] = parseInbox(inboxJson([node(undefined, 3000, 'sin id'), node('m1', 2000, 'hola')])).threads;
    expect(t.lastMsgAt).toBe(2000);
    // la vista previa sigue siendo lo último que pasó
    expect(t.preview).toBe('sin id');
  });

  it('con ids, es el más nuevo', () => {
    const [t] = parseInbox(inboxJson([node('m2', 3000, 'chau'), node('m1', 2000, 'hola')])).threads;
    expect(t.lastMsgAt).toBe(3000);
  });
});

const chat = (id: string, at: number, extra: Partial<IgThread> = {}): IgThread => ({
  id,
  fbid: `f${id}`,
  name: id,
  preview: 'hola',
  at,
  lastMsgAt: at,
  unread: false,
  avatar: `https://cdn/${id}?sig=${at}`,
  group: false,
  ...extra,
});

describe('bandeja de los avisos → lista', () => {
  beforeEach(() => {
    mockKv.clear();
    useIgStore.setState({ inbox: [], threads: {}, busy: {} });
  });

  it('mergeThreads reemplaza por id, agrega los nuevos y ordena por último movimiento', () => {
    const list = [chat('a', 30), chat('b', 20), chat('c', 10)];
    const merged = mergeThreads(list, [chat('c', 50, { preview: 'nuevo' }), chat('d', 25)]);
    expect(merged.map((t) => t.id)).toEqual(['c', 'a', 'd', 'b']);
    expect(merged[0].preview).toBe('nuevo');
  });

  it('las fotos firmadas que cambian no cuentan como cambio', () => {
    expect(sameInbox([chat('a', 1)], [{ ...chat('a', 1), avatar: 'otra' }])).toBe(true);
    expect(sameInbox([chat('a', 1)], [chat('a', 2)])).toBe(false);
  });

  it('actualiza la lista y la caché solo si cambió algo, y no arma una lista nueva sin la de la app', () => {
    expect(mergeInboxPage([chat('a', 1)])).toBe(false);
    expect(useIgStore.getState().inbox).toEqual([]);
    useIgStore.setState({ inbox: [chat('a', 10), chat('b', 5)] });
    expect(mergeInboxPage([{ ...chat('a', 10), avatar: 'otra' }])).toBe(false);
    expect(mergeInboxPage([chat('b', 20, { preview: 'nuevo', unread: true })])).toBe(true);
    expect(useIgStore.getState().inbox.map((t) => t.id)).toEqual(['b', 'a']);
    expect(JSON.parse(mockKv.get('ig_inbox_v2')!)[0].preview).toBe('nuevo');
  });
});

/* ---------- chat ---------- */

const threadJson = (msgs: [string, number][], older: string | null) => ({
  data: {
    get_slide_thread_nullable: {
      as_ig_direct_thread: {
        id: 'f1',
        viewer: { interop_messaging_user_fbid: ME },
        users: [{ username: 'ana', interop_messaging_user_fbid: '100' }],
        slide_messages: {
          edges: [...msgs].reverse().map(([id, at]) => ({ node: node(id, at, id) })),
          page_info: { has_next_page: !!older, end_cursor: older },
        },
      },
    },
  },
});

describe('loadThread', () => {
  beforeEach(() => {
    mockKv.clear();
    useIgStore.setState({ inbox: [], threads: {}, busy: {} });
  });

  it('si falla la página de mensajes viejos, lo nuevo igual se guarda', async () => {
    // lo guardado llega hasta 1000; lo nuevo empieza en 5000 (hay un hueco que pide ir para atrás)
    mockKv.set('ig_thread_v2:t1', JSON.stringify({ title: 'ana', handle: 'ana', fbid: 'f1', me: ME, messages: [{ id: 'm0', at: 1000, from: 'ana', user: 'ana', mine: false, text: 'viejo', kind: 'text', media: null, ratio: null, author: null, code: null, reactions: [] }], older: null, canSend: true }));
    const ig = {
      gql: jest.fn(async (op: string) => {
        if (op === 'IGDThreadDetailQuery') return threadJson([['m5', 5000], ['m6', 6000]], 'cur');
        throw new Error('falló la página vieja');
      }),
      goto: jest.fn(async () => {}),
    } as unknown as IgApi;
    const d = await loadThread(ig, 't1');
    expect(d.messages.map((m) => m.id)).toEqual(['m5', 'm6']);
    expect(useIgStore.getState().threads.t1.messages.map((m) => m.id)).toContain('m6');
    expect(JSON.parse(mockKv.get('ig_thread_v2:t1')!).messages.map((m: { id: string }) => m.id)).toContain('m6');
  });

  it('lo nuevo que se toca con lo guardado se junta sin repetir', async () => {
    mockKv.set('ig_thread_v2:t1', JSON.stringify({ title: 'ana', handle: 'ana', fbid: 'f1', me: ME, messages: [{ id: 'm5', at: 5000, from: 'ana', user: 'ana', mine: false, text: 'm5', kind: 'text', media: null, ratio: null, author: null, code: null, reactions: [] }], older: null, canSend: true }));
    const ig = { gql: jest.fn(async () => threadJson([['m5', 5000], ['m6', 6000]], null)), goto: jest.fn() } as unknown as IgApi;
    const d = await loadThread(ig, 't1');
    expect(d.messages.map((m) => m.id)).toEqual(['m5', 'm6']);
  });
});
