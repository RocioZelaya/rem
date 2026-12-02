import { openFake } from './sqlFake';
import { fridgle } from '@/db/fridgle';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

const SCHEMA = `
  CREATE TABLE fridgle_days (
    day_key TEXT PRIMARY KEY, day_number INTEGER, date TEXT NOT NULL, sentence TEXT NOT NULL DEFAULT '',
    finalized INTEGER NOT NULL DEFAULT 0, json TEXT NOT NULL
  );
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT);
`;

beforeAll(() => openFake(SCHEMA));

const day = (sentence: string, finalized: boolean, n = 3) => JSON.stringify({ sentence, finalized, day: n });

describe('fridgle: copia e importar', () => {
  it('importa una copia y devuelve cuántos días cambiaron', () => {
    const copy = { 'fridgle:day:2026-10-20': day('hola mundo', true), 'fridgle:name': '"x"' };
    expect(fridgle.importJson(JSON.stringify(copy))).toBe(1);
    expect(fridgle.list().map((d) => d.sentence)).toEqual(['hola mundo']);
    // importar lo mismo otra vez no cambia nada
    expect(fridgle.importJson(JSON.stringify(copy))).toBe(0);
  });

  it('"guardar copia" e "importar" son ida y vuelta', () => {
    expect(fridgle.importJson(JSON.stringify(fridgle.raw()))).toBe(0);
  });

  it('nunca pisa un poema armado con uno vacío o sin terminar', () => {
    expect(fridgle.importJson(JSON.stringify({ 'fridgle:day:2026-10-20': day('', false) }))).toBe(0);
    expect(fridgle.importJson(JSON.stringify({ 'fridgle:day:2026-10-20': day('otro', false) }))).toBe(0);
    expect(fridgle.list()[0].sentence).toBe('hola mundo');
  });

  it('rechaza lo que no es una copia', () => {
    expect(() => fridgle.importJson('[1,2]')).toThrow('bad-format');
    expect(() => fridgle.importJson('{roto')).toThrow(SyntaxError);
  });
});
