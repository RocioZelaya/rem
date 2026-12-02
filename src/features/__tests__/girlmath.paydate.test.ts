import { openFake } from './sqlFake';
import { ME, settlements } from '@/db/girlmath';
import { all } from '@/db';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

const SCHEMA = `
  CREATE TABLE settlements (
    id TEXT PRIMARY KEY, group_id TEXT NOT NULL, from_id TEXT NOT NULL, to_id TEXT NOT NULL, amount REAL NOT NULL, date TEXT NOT NULL
  );
`;

describe('settlements.setDate (GM-04)', () => {
  beforeEach(() => openFake(SCHEMA));

  it('cambia el día del pago y se puede deshacer', () => {
    settlements.add({ group_id: 'g', from_id: 'ana', to_id: ME, amount: 100, date: '2026-11-20' });
    const id = all<{ id: string }>('SELECT id FROM settlements')[0].id;
    const undo = settlements.setDate(id, '2026-10-03');
    expect(all<{ date: string }>('SELECT date FROM settlements')[0].date).toBe('2026-10-03');
    undo();
    expect(all<{ date: string }>('SELECT date FROM settlements')[0].date).toBe('2026-11-20');
  });

  it('el mismo día o un pago que no existe no hacen nada', () => {
    settlements.add({ group_id: 'g', from_id: 'ana', to_id: ME, amount: 100, date: '2026-11-20' });
    const id = all<{ id: string }>('SELECT id FROM settlements')[0].id;
    settlements.setDate(id, '2026-11-20')();
    settlements.setDate('nope', '2026-01-01')();
    expect(all<{ date: string }>('SELECT date FROM settlements')[0].date).toBe('2026-11-20');
  });
});
