import { fitContain, pageAt, panLimit } from '../geometry';

describe('visor: foto entera en la caja (DIS-14)', () => {
  it('4:5 en una caja más alta: todo el ancho', () => {
    expect(fitContain(400, 600, 0.8)).toEqual({ width: 400, height: 500 });
  });
  it('apaisada: todo el ancho', () => {
    expect(fitContain(400, 600, 2)).toEqual({ width: 400, height: 200 });
  });
  it('alta y angosta: todo el alto', () => {
    expect(fitContain(400, 600, 0.5)).toEqual({ width: 300, height: 600 });
  });
  it('sin proporción conocida, la caja entera', () => {
    expect(fitContain(400, 600, null)).toEqual({ width: 400, height: 600 });
    expect(fitContain(400, 600, NaN)).toEqual({ width: 400, height: 600 });
  });
});

describe('visor: página visible', () => {
  it('redondea a la más cercana y no se pasa', () => {
    expect(pageAt(0, 400, 3)).toBe(0);
    expect(pageAt(210, 400, 3)).toBe(1);
    expect(pageAt(5000, 400, 3)).toBe(2);
    expect(pageAt(-50, 400, 3)).toBe(0);
    expect(pageAt(100, 0, 3)).toBe(0);
  });
});

describe('visor: arrastre con zoom', () => {
  it('sin zoom no se mueve; agrandada, hasta el borde', () => {
    expect(panLimit(300, 400, 1)).toBe(0);
    expect(panLimit(300, 400, 2)).toBe(100);
  });
});
