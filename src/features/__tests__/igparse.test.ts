import { codeFromUrl, mergeMessages, parseCollections, parseInbox, parseMessage, parseStories, parseThread, previewOf } from '../brainrot/ig/parse';

// Respuestas de ejemplo con la forma de las de instagram.com (datos inventados)
const ME = '900';
const sender = (fbid: string, username: string) => ({ name: username, user_dict: { username } });

const text = (id: string, at: number, from: string, body: string, extra = {}) => ({
  message_id: id,
  timestamp_ms: String(at),
  sender_fbid: from,
  sender: sender(from, from === ME ? 'yo' : 'ana'),
  content_type: 'TEXT',
  text_body: body,
  content: { __typename: 'SlideMessageText', text_body: body },
  reactions: [],
  ...extra,
});

const reel = (id: string, at: number) => ({
  message_id: id,
  timestamp_ms: String(at),
  sender_fbid: '100',
  sender: sender('100', 'ana'),
  content_type: 'MESSAGE_INLINE_SHARE',
  text_body: '',
  content: {
    __typename: 'SlideMessageXMAContent',
    xma_text_body: '',
    xma: {
      __typename: 'SlideMessagePortraitXMA',
      header_title_text: 'creadora',
      target_url: 'https://www.instagram.com/reel/DajDYf_yDgI/?id=1_2',
      preview_image: { url: 'https://cdn/x.jpg', width: 1080, height: 1920, preview_image_decoration_type: 'REEL' },
    },
  },
  reactions: [{ reaction: '❤', sender_fbid: ME }],
});

describe('mensajes de instagram (GraphQL)', () => {
  it('reconoce texto, reels, posts, fotos, stories y avisos', () => {
    expect(parseMessage(text('m1', 1, '100', ' hola '), ME)).toMatchObject({ id: 'm1', kind: 'text', text: 'hola', mine: false, user: 'ana' });
    expect(parseMessage(text('m2', 2, ME, 'chau'), ME)).toMatchObject({ mine: true });
    expect(parseMessage(reel('m3', 3), ME)).toMatchObject({ kind: 'clip', code: 'DajDYf_yDgI', author: 'creadora', reactions: ['❤'], ratio: 1920 / 1080 });

    const post = reel('m4', 4);
    post.content.xma.target_url = 'https://www.instagram.com/p/Daivmt5DJ4r/?carousel_share_child_media_id=1';
    post.content.xma.preview_image.preview_image_decoration_type = 'COLLAGE';
    expect(parseMessage(post, ME)).toMatchObject({ kind: 'post', code: 'Daivmt5DJ4r' });

    expect(
      parseMessage(
        {
          message_id: 'm5',
          timestamp_ms: '5',
          sender_fbid: '100',
          content: { __typename: 'SlideMessageImageContent', attachments: [{ preview_cdn_url: 'https://cdn/p.jpg', preview_width: 640, preview_height: 480 }] },
        },
        ME,
      ),
    ).toMatchObject({ kind: 'photo', media: 'https://cdn/p.jpg', ratio: 0.75 });

    expect(
      parseMessage(
        {
          message_id: 'm6',
          timestamp_ms: '6',
          sender_fbid: '100',
          content_type: 'MONTAGE_SHARE_XMA',
          content: {
            __typename: 'SlideMessageXMAContent',
            xma_text_body: 'jajaja',
            xma: { __typename: 'SlideMessageExpiredPlaceholderXMA', caption_body_text: 'Story unavailable', eyebrow_text: "Replied to @ana's story" },
          },
        },
        ME,
      ),
    ).toMatchObject({ kind: 'info', text: 'jajaja\n(story que ya no está)' });

    // "x reaccionó a tu mensaje" no se muestra: la reacción ya está en la burbuja
    expect(
      parseMessage({ message_id: 'm7', content: { __typename: 'SlideMessageAdminText', is_reaction_action_log: true, text_fragments: [{ plaintext: 'x reacted' }] } }, ME),
    ).toBeNull();
  });

  it('saca el código de un reel o post de su dirección', () => {
    expect(codeFromUrl('https://www.instagram.com/reels/AbCdEf123/')).toBe('AbCdEf123');
    expect(codeFromUrl('https://www.instagram.com/stories/ana/123')).toBeNull();
  });

  it('arma la vista previa de la bandeja', () => {
    expect(previewOf(parseMessage(text('a', 1, ME, 'dale'), ME))).toBe('vos: dale');
    expect(previewOf(parseMessage(reel('b', 2), ME))).toBe('mandó un reel');
    // en la bandeja lo compartido viene sin detalle: se usa el resumen de Instagram
    const bare = { message_id: 'c', sender_fbid: ME, content: { __typename: 'SlideMessageXMAContent' }, igd_snippet: 'You sent an attachment.' };
    expect(previewOf(parseMessage(bare, ME))).toBe('vos: mandó un adjunto');
    expect(previewOf(parseMessage({ ...bare, sender_fbid: '100', igd_snippet: 'ana sent an attachment.' }, ME))).toBe('ana mandó un adjunto');
  });

  it('lee la bandeja: nombre, último mensaje (salteando avisos de reacción) y si está sin leer', () => {
    const thread = (key: string, last: object[], watermark: number) => ({
      node: {
        as_ig_direct_thread: {
          id: `f${key}`,
          thread_key: key,
          thread_title: `chat ${key}`,
          last_activity_timestamp_ms: '50',
          is_group: false,
          users: [{ username: 'ana', full_name: 'Ana', profile_pic_url: 'https://cdn/a.jpg' }],
          viewer: { interop_messaging_user_fbid: ME },
          slide_read_receipts: [{ participant_fbid: ME, watermark_timestamp_ms: String(watermark) }],
          slide_messages: { edges: last.map((node) => ({ node })) },
        },
      },
    });
    const r = parseInbox({
      data: {
        get_slide_mailbox_for_iris_subscription: {
          id: 'box',
          threads_by_folder: {
            edges: [
              thread('1', [{ message_id: 'r', content: { __typename: 'SlideMessageAdminText', is_reaction_action_log: true } }, text('t', 50, '100', 'nuevo')], 10),
              thread('2', [text('u', 40, '100', 'viejo')], 45),
            ],
            page_info: { end_cursor: 'c2', has_next_page: true },
          },
        },
      },
    });
    expect(r.cursor).toBe('c2');
    expect(r.mailbox).toBe('box');
    expect(r.threads[0]).toMatchObject({ id: '1', fbid: 'f1', name: 'chat 1', preview: 'nuevo', unread: true, avatar: 'https://cdn/a.jpg', at: 50 });
    expect(r.threads[1]).toMatchObject({ preview: 'viejo', unread: false });
  });

  it('lee un chat del más viejo al más nuevo y junta páginas sin repetir', () => {
    const d = parseThread({
      data: {
        get_slide_thread_nullable: {
          as_ig_direct_thread: {
            id: 'f1',
            thread_title: 'Ana',
            is_group: false,
            users: [{ username: 'ana', interop_messaging_user_fbid: '100' }],
            viewer: { interop_messaging_user_fbid: ME },
            slide_messages: { edges: [{ node: text('b', 2, ME, 'dos') }, { node: text('a', 1, '100', 'uno') }], page_info: { end_cursor: 'old', has_next_page: true } },
          },
        },
      },
    })!;
    expect(d).toMatchObject({ title: 'Ana', handle: 'ana', fbid: 'f1', me: ME, older: 'old', canSend: true });
    expect(d.messages.map((m) => m.id)).toEqual(['a', 'b']);
    const older = [parseMessage(text('z', 0, '100', 'cero'), ME)!, d.messages[0]];
    expect(mergeMessages(older, d.messages).map((m) => m.id)).toEqual(['z', 'a', 'b']);
  });
});

describe('stories y colecciones (GraphQL)', () => {
  it('lee las stories de varias personas con id, me gusta y video', () => {
    const r = parseStories({
      data: {
        xdt_api__v1__feed__reels_media: {
          reels_media: [
            {
              id: '42',
              user: { username: 'ana', profile_pic_url: 'https://cdn/a.jpg' },
              items: [
                { id: '7_42', pk: '7', taken_at: 100, has_liked: true, image_versions2: { candidates: [{ url: 'https://cdn/s.jpg' }] }, video_versions: [{ url: 'https://cdn/s.mp4' }], video_duration: 12.5 },
              ],
            },
          ],
        },
      },
    });
    expect(r[0]).toMatchObject({ userId: '42', username: 'ana' });
    expect(r[0].items[0]).toMatchObject({ pk: '7', liked: true, video: 'https://cdn/s.mp4', duration: 12.5, canReply: true });
  });

  it('solo muestra las colecciones creadas (sin "todo" ni "audio")', () => {
    const r = parseCollections({
      data: {
        viewer: {
          collections_unified_with_auto_collections: {
            edges: [
              { node: { __typename: 'IGAllMediaAutoCollection', collection_id: 'ALL_MEDIA_AUTO_COLLECTION' } },
              { node: { __typename: 'XDTAudioAutoCollection', collection_id: 'AUDIO_AUTO_COLLECTION' } },
              { node: { __typename: 'MediaCollection', collection_id: '5', collection_name: 'viajes', collection_media_count: 3, cover_media: { image_versions2: { candidates: [{ url: 'https://cdn/c.jpg' }] } } } },
            ],
            page_info: { end_cursor: '11', has_next_page: true },
          },
        },
      },
    });
    expect(r.collections).toEqual([{ id: '5', name: 'viajes', count: 3, cover: 'https://cdn/c.jpg' }]);
    expect(r.cursor).toBe('11');
  });
});
