import { searchNotes } from '../notes/search';

const note = (id: string, title: string, body = '', hidden = 0) => ({ id, title, body, hidden });

describe('buscador de notas', () => {
  const list = [
    note('a', 'Compras', 'leche, pan y café'),
    note('b', 'Diario', 'hoy fui a la plaza con Sofía'),
    note('c', 'Secreto de café', 'nadie lo sabe', 1),
    note('d', 'Ideas', 'cosas ocultas', 1),
    note('e', 'Lista del súper', ''),
  ];
  const items = { e: ['tomates', 'Azúcar'] };

  it('ignora tildes y mayúsculas', () => {
    expect(searchNotes(list, items, 'CAFE').map((n) => n.id)).toEqual(['a', 'c']);
    expect(searchNotes(list, items, 'sofia').map((n) => n.id)).toEqual(['b']);
  });

  it('pide todas las palabras', () => {
    expect(searchNotes(list, items, 'pan leche').map((n) => n.id)).toEqual(['a']);
    expect(searchNotes(list, items, 'pan plaza')).toEqual([]);
  });

  it('en las ocultas solo mira el título', () => {
    expect(searchNotes(list, items, 'ocultas')).toEqual([]);
    expect(searchNotes(list, items, 'secreto').map((n) => n.id)).toEqual(['c']);
  });

  it('busca en los ítems de las checklists', () => {
    expect(searchNotes(list, items, 'azucar').map((n) => n.id)).toEqual(['e']);
  });

  it('sin palabras no devuelve nada', () => {
    expect(searchNotes(list, items, '   ')).toEqual([]);
  });
});
