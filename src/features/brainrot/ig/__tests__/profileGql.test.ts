/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
// Tu perfil (IG-17, v3.28): "A server error field_exception occured" con el doc_id nuevo de la página
jest.mock('@/db', () => ({ getKvJson: (_k: string, d: unknown) => d, setKv: jest.fn(), run: jest.fn() }));

import { GQL_DOCS, gqlScript, type GqlOp } from '../gql';

/** Corre el script como la página: `modules` hace de window.require y `answers` de lo que contesta Instagram */
async function runGql(op: GqlOp, modules: Record<string, unknown>, answers: string[]) {
  const sent: string[] = [];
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
    sent.push(new URLSearchParams(init.body).get('doc_id')!);
    const text = answers[sent.length - 1] ?? '{"data":{"ok":1}}';
    return { status: 200, text: async () => text };
  });
  new Function('window', 'document', 'fetch', 'URLSearchParams', gqlScript('c', op, { username: 'yo' }))(window, document, fetch, URLSearchParams);
  for (let i = 0; i < 20 && !replies.length; i++) await new Promise((r) => setTimeout(r, 0));
  return { sent, replies };
}

const tokens = { DTSGInitialData: { token: 'd' }, LSD: { token: 'l' } };

describe('perfil: field_exception con el doc_id de la página', () => {
  it('reintenta con el doc_id guardado en rem', async () => {
    const { sent, replies } = await runGql('PolarisProfilePostsQuery', { ...tokens, PolarisProfilePostsQuery_instagramRelayOperation: '29911767465181002' }, [
      '{"errors":[{"message":"A server error field_exception occured. Check server logs for details."}]}',
      '{"data":{"xdt_api__v1__feed__user_timeline_graphql_connection":{"edges":[]}}}',
    ]);
    expect(sent).toEqual(['29911767465181002', GQL_DOCS.PolarisProfilePostsQuery]);
    expect(replies[0].text).toContain('xdt_api__v1__feed__user_timeline_graphql_connection');
  });

  it('un límite de pedidos no se reintenta', async () => {
    const { sent } = await runGql('PolarisProfilePostsQuery', { ...tokens, PolarisProfilePostsQuery_instagramRelayOperation: '1' }, ['{"errors":[{"message":"Rate limit exceeded"}]}']);
    expect(sent).toHaveLength(1);
  });
});
