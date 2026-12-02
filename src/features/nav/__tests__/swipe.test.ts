import { nextChip, nextSection } from '../tabs';

jest.mock('@/db', () => ({
  getKvJson: (_: string, f: unknown) => f,
  setKv: () => {},
  useQuery: (fn: () => unknown) => fn(),
}));

describe('deslizar a los costados (NAV-07)', () => {
  const visible = ['index', 'brainrot', 'notas', 'kindle'];

  it('pasa a la sección visible vecina, en el orden de la barra', () => {
    expect(nextSection(visible, 'brainrot', 1)).toBe('notas');
    expect(nextSection(visible, 'brainrot', -1)).toBe('index');
  });

  it('salta las ocultas porque solo mira las visibles', () => {
    // fases y girl math ocultas: de notas a lecturas directo
    expect(nextSection(visible, 'notas', 1)).toBe('kindle');
  });

  it('no da la vuelta en los bordes', () => {
    expect(nextSection(visible, 'index', -1)).toBeNull();
    expect(nextSection(visible, 'kindle', 1)).toBeNull();
  });

  it('una sección que no se ve no navega', () => {
    expect(nextSection(visible, 'fases', 1)).toBeNull();
  });

  it('chips: el vecino, y null en el borde para seguir a la sección', () => {
    const chips = ['ig', 'x'];
    expect(nextChip(chips, 'ig', 1)).toBe('x');
    expect(nextChip(chips, 'x', -1)).toBe('ig');
    expect(nextChip(chips, 'x', 1)).toBeNull();
    expect(nextChip(chips, 'ig', -1)).toBeNull();
    expect(nextChip(chips, 'otro', 1)).toBeNull();
  });
});
