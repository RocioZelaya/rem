// el historial de la web ya no va en la app (lo tiene solo su celu); queda de respaldo fuera del bundle
import imported from '../../../backup/fridgle-historial.json';
import { dateOfKey, parseFridgleDay, poemLines } from '../fridgle/parse';

describe('fridgle', () => {
  it('fecha de la clave con ceros', () => {
    expect(dateOfKey('fridgle:day:2026-1-5')).toBe('2026-01-05');
    expect(dateOfKey('fridgle:day:2026-10-25')).toBe('2026-10-25');
    expect(dateOfKey('fridgle:dark')).toBeNull();
  });

  it('lee un día guardado por el juego', () => {
    const d = parseFridgleDay('fridgle:day:2026-10-20', JSON.stringify({ sentence: 'hola\n  mundo', finalized: true, day: 12 }))!;
    expect(d).toMatchObject({ date: '2026-10-20', dayNumber: 12, finalized: true, sentence: 'hola\n  mundo' });
    expect(parseFridgleDay('fridgle:name', '"x"')).toBeNull();
    expect(parseFridgleDay('fridgle:day:2026-10-20', '{roto')).toBeNull();
  });

  it('renglones con sangría y palabras', () => {
    expect(poemLines('a b\n\n   c,')).toEqual([
      { indent: 0, words: ['a', 'b'] },
      { indent: 3, words: ['c,'] },
    ]);
  });

  it('la historia traída de la web se puede leer entera', () => {
    const days = Object.entries(imported as Record<string, string>).map(([k, v]) => parseFridgleDay(k, v));
    expect(days.length).toBeGreaterThan(0);
    expect(days.every((d) => d && d.sentence.length > 0)).toBe(true);
  });
});
