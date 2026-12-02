import { textSendVariables } from '../brainrot/ig/inbox';
import { parseMessage, parseThread, replyLabel, replySnippet, replyTo } from '../brainrot/ig/parse';
import thread from './fixtures/ig-thread-replies-2026-11.json';

// IG-22: a qué responde cada mensaje (forma real de IGDThreadDetailQuery, datos inventados)
describe('IG: respuestas a mensajes', () => {
  const d = parseThread(thread)!;
  const byId = (id: string) => d.messages.find((m) => m.id === id)!;

  it('lee a qué mensaje responde cada uno, de quién era y qué decía', () => {
    // texto tuyo respondido por ella (los renglones se juntan con " · ")
    expect(byId('mid.$fake7').reply).toEqual({ id: 'mid.$fake6', mine: true, from: 'Yo', self: false, text: '¿vamos a ver la peli nueva? · la de los gatitos', what: 'text' });
    // un reel que ella misma mandó
    expect(byId('mid.$fake3').reply).toMatchObject({ id: 'mid.$fake2', mine: false, from: 'Ana Pérez', self: true, text: '', what: 'reel' });
    // tu respuesta a su story
    expect(byId('mid.$fake5').reply).toMatchObject({ mine: true, what: 'story', text: 'QUE LINDA' });
    // una foto "de una vista": no trae nada que leer, se dice que era una foto
    expect(byId('mid.$fake9').reply).toMatchObject({ mine: false, from: 'Ana Pérez', what: 'photo', text: '' });
    // los que no responden a nada
    expect(byId('mid.$fake6').reply).toBeNull();
  });

  it('arma la línea de arriba de la cita como Instagram', () => {
    expect(replyLabel(byId('mid.$fake9'))).toBe('respondiste a Ana Pérez');
    expect(replyLabel(byId('mid.$fake7'))).toBe('te respondió');
    expect(replyLabel(byId('mid.$fake3'))).toBe('se respondió');
    expect(replyLabel(byId('mid.$fake1'))).toBe('te respondiste');
    // si Instagram no dice de quién era, el nombre del chat
    expect(replyLabel({ mine: true, reply: { ...byId('mid.$fake9').reply!, from: '' } }, 'Ana')).toBe('respondiste a Ana');
    expect(replyLabel(byId('mid.$fake6'))).toBe('');
  });

  it('el texto de la cita: lo que decía o qué era', () => {
    expect(replySnippet(byId('mid.$fake9').reply!)).toBe('una foto');
    expect(replySnippet(byId('mid.$fake3').reply!)).toBe('un reel');
    expect(replySnippet(byId('mid.$fake1').reply!)).toBe('acordate de traer el cargador');
    expect(replySnippet({ text: '', what: 'other' })).toBe('un mensaje');
  });

  it('si solo viene el id, igual sabe que es una respuesta', () => {
    const m = parseMessage({ message_id: 'x', sender_fbid: '100', content: { __typename: 'SlideMessageText', text_body: 'hola' }, replied_to_message_id: 'mid.$y' }, '900');
    expect(m?.reply).toMatchObject({ id: 'mid.$y', what: 'other' });
  });

  it('la respuesta que estás por mandar arma la misma cita que verá el chat', () => {
    expect(replyTo(byId('mid.$fake6'))).toEqual({ id: 'mid.$fake6', mine: true, from: 'Yo', self: true, text: '¿vamos a ver la peli nueva? · la de los gatitos', what: 'text' });
    expect(replyTo(byId('mid.$fake3'))).toMatchObject({ id: 'mid.$fake3', mine: false, self: false, what: 'text' });
  });
});

describe('IG: mandar con respuesta', () => {
  it('va el message_id respondido en reply_to_message_id, como instagram.com', () => {
    const v = textSendVariables('340000000000001', 'dale', '123', 'mid.$fake6');
    expect(v).toMatchObject({
      ig_thread_igid: '340000000000001',
      offline_threading_id: '123',
      reply_to_message_id: 'mid.$fake6',
      replied_to_item_id: null,
      replied_to_client_context: null,
      text: { sensitive_string_value: 'dale' },
    });
  });
  it('sin respuesta, todo en null como antes', () => {
    expect(textSendVariables('1', 'hola', '9')).toMatchObject({ reply_to_message_id: null, replied_to_item_id: null, replied_to_client_context: null });
  });
});
