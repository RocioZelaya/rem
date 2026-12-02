/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
jest.mock('@/db', () => ({ all: jest.fn(() => []), run: jest.fn(), getKv: jest.fn(), setKv: jest.fn(), getKvJson: jest.fn((_k: string, d: unknown) => d) }));
jest.mock('@/features/notify/ig', () => ({ notifyIgThreads: jest.fn(() => Promise.resolve()) }));

import { setKv } from '@/db';
import { IgError } from '../brainrot/ig/error';
import { gqlFailure, igFailure, IG_LAST_ERROR, saveIgError } from '../brainrot/ig/gql';
import { replyToStory, setStoryLiked, storyReplyVariables } from '../brainrot/ig/inbox';
import type { IgApi } from '../brainrot/ig/IgBridge';

describe('responder una story (IG-14)', () => {
  it('manda el pk de la story (no "<pk>_<usuario>"), como instagram.com', () => {
    const v = storyReplyVariables({ pk: '3700000000000000001', ownerId: '555' }, 'jaja', '777');
    expect(v.data).toEqual({
      is_shh_mode: false,
      media_id: '3700000000000000001',
      reaction_emoji: null,
      reel_id: '555',
      sampled: false,
      share_client_context: '777',
      text: { sensitive_string_value: 'jaja' },
    });
    expect(v.send_data).toEqual({ forwarded_from_thread_id: null, is_forwarded_from_own_message: null, offline_threading_id: '777', recipient_users: '["555"]', thread_id: null });
  });

  const fakeIg = (gql: jest.Mock): IgApi => ({ gql, get: jest.fn(), run: jest.fn(), goto: jest.fn(() => Promise.resolve()) }) as unknown as IgApi;

  it('si Instagram la rechaza, recarga y reintenta una vez con el mismo id', async () => {
    const gql = jest.fn().mockRejectedValueOnce(new IgError('http', 'Instagram dijo: nope')).mockResolvedValueOnce({ data: { ok: {} } });
    await replyToStory(fakeIg(gql), { pk: '1', ownerId: '2' }, 'hola');
    expect(gql).toHaveBeenCalledTimes(2);
    const [a, b] = gql.mock.calls.map((c) => c[1].send_data.offline_threading_id);
    expect(a).toBe(b);
    expect(gql.mock.calls[0][1].data.media_id).toBe('1');
  });

  it('el motivo real de Instagram llega a quien llamó', async () => {
    const err = new IgError('http', 'Instagram dijo: Story not found');
    const gql = jest.fn().mockRejectedValue(err);
    await expect(replyToStory(fakeIg(gql), { pk: '9', ownerId: '2' }, 'otro')).rejects.toBe(err);
  });

  it('me gusta en story: con el pk y con reintento', async () => {
    const gql = jest.fn().mockRejectedValueOnce(new IgError('http', 'x')).mockResolvedValueOnce({ data: { ok: {} } });
    await setStoryLiked(fakeIg(gql), '42', true);
    expect(gql).toHaveBeenCalledTimes(2);
    expect(gql.mock.calls[1]).toEqual(['usePolarisStoriesV4LikeMutationLikeMutation', { input: { media_id: '42' } }]);
  });
});

describe('errores de Instagram con su motivo (IG-14, INT-03)', () => {
  it('detecta respuestas con error aunque lleguen con 200', () => {
    expect(gqlFailure({ data: { x: { id: 1 } } }, true)).toBeNull();
    expect(gqlFailure({ errors: [{ message: 'Bad media id' }], data: { x: null } }, true)).toBe('Bad media id');
    // un cambio que no devolvió nada no es un "enviado"
    expect(gqlFailure({ data: { x: null } }, true)).toBe('');
    expect(gqlFailure({ data: { x: null } }, false)).toBeNull();
    // error suelto en un campo con datos: sirve igual
    expect(gqlFailure({ errors: [{ message: 'campo' }], data: { posts: [1] } })).toBeNull();
    // errores "de Facebook" y status fail
    expect(gqlFailure({ error: 1357004, errorSummary: 'Sorry, something went wrong', errorDescription: 'Please try again' })).toBe('Please try again');
    expect(gqlFailure({ status: 'fail', message: 'feedback_required' })).toBe('feedback_required');
    expect(gqlFailure(null)).toBe('');
  });

  it('muestra lo que dijo Instagram; el límite de pedidos va aparte', () => {
    const e = igFailure('Story not found', 400);
    expect(e.code).toBe('http');
    expect(e.message).toContain('Story not found');
    expect(igFailure('Please wait a few minutes before you try again.').code).toBe('rate');
    expect(igFailure('Generated error').code).toBe('http');
    expect(igFailure('').message).not.toBe('');
  });

  it('guarda el último error en kv (paso, motivo, cuándo)', () => {
    const e = saveIgError('IGDirectStoryShareReplyMutation', 'http', 'Instagram dijo: nope', 400);
    expect(e).toMatchObject({ step: 'IGDirectStoryShareReplyMutation', reason: 'http', detail: 'Instagram dijo: nope', status: 400 });
    expect(Date.parse(e.at)).not.toBeNaN();
    expect(setKv).toHaveBeenCalledWith(IG_LAST_ERROR, JSON.stringify(e));
  });
});
