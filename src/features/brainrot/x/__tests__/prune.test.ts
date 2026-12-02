import { pruneTweets } from '../store';
import type { Tweet } from '../types';

jest.mock('@/db', () => ({ getKv: () => null, getKvJson: (_k: string, f: unknown) => f, setKv: () => {} }));

const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i), { id: String(i) } as Tweet]));

describe('pruneTweets', () => {
  it('no toca nada bajo el tope', () => {
    const t = many(5);
    expect(pruneTweets(t, new Set(), 10)).toBe(t);
  });

  it('saca los más viejos y deja el tope', () => {
    const out = pruneTweets(many(15), new Set(), 10);
    expect(Object.keys(out)).toEqual(['5', '6', '7', '8', '9', '10', '11', '12', '13', '14']);
  });

  it('nunca saca los del feed aunque sean viejos', () => {
    const out = pruneTweets(many(15), new Set(['0', '1']), 10);
    expect(Object.keys(out)).toHaveLength(10);
    expect(out['0']).toBeDefined();
    expect(out['1']).toBeDefined();
    expect(out['2']).toBeUndefined();
  });
});
