import { otidFor, sentOtid, sentSince, type IgThreadDetail } from '../brainrot/ig/inbox';

describe('IG: reintentar un mensaje no lo duplica', () => {
  it('el mismo texto en el mismo chat reusa el id hasta que sale', () => {
    const a = otidFor('dm:1|hola', 1_000_000);
    expect(otidFor('dm:1|hola', 1_005_000)).toBe(a);
    expect(otidFor('dm:2|hola', 1_005_000)).not.toBe(a);
    sentOtid('dm:1|hola');
    expect(otidFor('dm:1|hola', 1_006_000)).not.toBe(a);
  });
  it('pasados 10 min el mismo texto es un mensaje nuevo', () => {
    const a = otidFor('dm:3|jaja', 2_000_000);
    expect(otidFor('dm:3|jaja', 2_000_000 + 11 * 60_000)).not.toBe(a);
  });
  it('después de una recarga, mira si el mensaje ya está en el chat', () => {
    const d = { messages: [{ mine: true, text: 'hola ', at: 5_000_000 }, { mine: false, text: 'chau', at: 5_100_000 }] } as unknown as IgThreadDetail;
    expect(sentSince(d, 'hola', 5_010_000)).toBe(true);
    expect(sentSince(d, 'hola', 5_100_000)).toBe(false); // uno viejo con el mismo texto no cuenta
    expect(sentSince(d, 'chau', 5_000_000)).toBe(false); // no es tuyo
    expect(sentSince(null, 'hola', 0)).toBe(false);
  });
});
