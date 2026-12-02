import { openFake, run } from './sqlFake';
import { groups, ME, people, settlements } from '@/db/girlmath';
import { plants } from '@/db/plants';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

// Solo las tablas que tocan estos tests (copiadas de las migraciones de src/db/index.ts)
const SCHEMA = `
  CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
  INSERT INTO people (id, name, color) VALUES ('me', 'yo', '#B8C9B0');
  CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, emoji TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE group_members (group_id TEXT NOT NULL, person_id TEXT NOT NULL, PRIMARY KEY (group_id, person_id));
  CREATE TABLE expenses (
    id TEXT PRIMARY KEY, group_id TEXT NOT NULL, title TEXT NOT NULL, amount REAL NOT NULL,
    paid_by TEXT NOT NULL, date TEXT NOT NULL, split_kind TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE expense_shares (expense_id TEXT NOT NULL, person_id TEXT NOT NULL, amount REAL NOT NULL, PRIMARY KEY (expense_id, person_id));
  CREATE TABLE settlements (
    id TEXT PRIMARY KEY, group_id TEXT NOT NULL, from_id TEXT NOT NULL, to_id TEXT NOT NULL, amount REAL NOT NULL, date TEXT NOT NULL
  );
  CREATE TABLE plants (
    id TEXT PRIMARY KEY, species_id TEXT, name TEXT NOT NULL, outdoor INTEGER NOT NULL DEFAULT 0,
    water_days INTEGER, created_at INTEGER NOT NULL
  );
  CREATE TABLE plant_waterings (plant_id TEXT NOT NULL, date TEXT NOT NULL, PRIMARY KEY (plant_id, date));
`;

beforeAll(() => openFake(SCHEMA));

describe('girl math: pagos y grupos', () => {
  it('saldar se deshace y un pago se borra y vuelve', () => {
    const sofi = people.add('Sofi');
    const g = groups.create('depto', '🏠', [sofi.id]);
    const undo = settlements.add({ group_id: g, from_id: sofi.id, to_id: ME, amount: 1500.5, date: '2026-10-31' });
    expect(groups.settlements(g)).toHaveLength(1);
    undo();
    expect(groups.settlements(g)).toHaveLength(0);

    settlements.add({ group_id: g, from_id: sofi.id, to_id: ME, amount: 200, date: '2026-10-30' });
    const [s] = groups.settlements(g);
    const back = settlements.remove(s.id);
    expect(groups.settlements(g)).toHaveLength(0);
    back();
    expect(groups.settlements(g)).toEqual([s]);
  });

  it('editar cambia nombre y emoji y suma personas sin sacar a nadie', () => {
    const juli = people.add('Juli');
    const marti = people.add('Marti');
    const g = groups.create('viaje', '✈️', [juli.id]);
    groups.edit(g, '  viaje a Bariloche ', '🏖️', [marti.id, juli.id]);
    expect(groups.get(g)).toMatchObject({ name: 'viaje a Bariloche', emoji: '🏖️' });
    expect(groups.members(g).map((m) => m.id).sort()).toEqual([ME, juli.id, marti.id].sort());
  });
});

describe('plantas: regué todas', () => {
  it('riega todas y un deshacer devuelve todo como estaba', () => {
    for (const id of ['a', 'b', 'c']) seedPlant(id);
    // "b" ya estaba regada hoy: deshacer no le saca ese riego
    plants.water('b', '2026-10-31');
    const undo = plants.waterAll(['a', 'b', 'c'], '2026-10-31');
    expect(plants.list().map((p) => p.last_watered)).toEqual(['2026-10-31', '2026-10-31', '2026-10-31']);
    undo();
    expect(plants.list().map((p) => p.last_watered)).toEqual(['2026-10-20', '2026-10-31', '2026-10-20']);
  });
});

function seedPlant(id: string) {
  // planta regada por última vez el 20 (sin pasar por plants.add, que usa la fecha de hoy)
  run('INSERT INTO plants (id, name, created_at) VALUES (?,?,?)', [id, id, id.charCodeAt(0)]);
  run('INSERT INTO plant_waterings (plant_id, date) VALUES (?,?)', [id, '2026-10-20']);
}
