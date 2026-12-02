import { all, first, restore, run, snapshot, tx } from './index';
import { dayKey } from '@/lib/dates';
import { newId } from '@/lib/random';

export interface PlantRow {
  id: string;
  species_id: string | null;
  name: string;
  outdoor: number;
  /** solo las cargadas a mano: cada cuántos días regarla */
  water_days: number | null;
  created_at: number;
  /** hacia dónde da su ventana (PLA-06): 'N'…'NW' o null si no se sabe */
  facing: string | null;
  /** último riego (null si todavía no se regó en rem) */
  last_watered: string | null;
}

const SELECT = `SELECT p.*, (SELECT MAX(date) FROM plant_waterings w WHERE w.plant_id = p.id) AS last_watered FROM plants p`;

export const plants = {
  list: () => all<PlantRow>(`${SELECT} ORDER BY p.created_at`),
  get: (id: string) => first<PlantRow>(`${SELECT} WHERE p.id = ?`, [id]),
  waterings: (id: string) => all<{ date: string }>('SELECT date FROM plant_waterings WHERE plant_id = ? ORDER BY date DESC', [id]).map((r) => r.date),
  add(p: { speciesId: string | null; name: string; outdoor: boolean; waterDays: number | null; facing?: string | null }): string {
    const id = newId();
    run('INSERT INTO plants (id, species_id, name, outdoor, water_days, facing, created_at) VALUES (?,?,?,?,?,?,?)', [
      id,
      p.speciesId,
      p.name,
      p.outdoor ? 1 : 0,
      p.waterDays,
      p.facing ?? null,
      Date.now(),
    ]);
    // al agregarla cuenta como regada ese día (PLA-01)
    run('INSERT OR IGNORE INTO plant_waterings (plant_id, date) VALUES (?,?)', [id, dayKey(new Date())]);
    return id;
  },
  update: (id: string, p: { name: string; outdoor: boolean; waterDays: number | null; facing: string | null }) =>
    run('UPDATE plants SET name = ?, outdoor = ?, water_days = ?, facing = ? WHERE id = ?', [p.name, p.outdoor ? 1 : 0, p.waterDays, p.facing, id]),
  /** "regué": devuelve cómo deshacerlo */
  water(id: string, date: string): () => void {
    const had = !!first('SELECT 1 FROM plant_waterings WHERE plant_id = ? AND date = ?', [id, date]);
    run('INSERT OR IGNORE INTO plant_waterings (plant_id, date) VALUES (?,?)', [id, date]);
    return () => {
      if (!had) run('DELETE FROM plant_waterings WHERE plant_id = ? AND date = ?', [id, date]);
    };
  },
  /** "regué todas" (dailies): un solo deshacer las devuelve a todas */
  waterAll(ids: string[], date: string): () => void {
    const undos: (() => void)[] = [];
    tx(() => {
      for (const id of ids) undos.push(plants.water(id, date));
    });
    return () => tx(() => undos.forEach((u) => u()));
  },
  /** Desmarca un riego (desde dailies) */
  unwater: (id: string, date: string) => run('DELETE FROM plant_waterings WHERE plant_id = ? AND date = ?', [id, date]),
  /** Borra la planta con su historial de riego; devuelve cómo deshacerlo */
  remove(id: string): () => void {
    const snaps = [snapshot('plants', 'id = ?', [id]), snapshot('plant_waterings', 'plant_id = ?', [id])];
    tx(() => {
      run('DELETE FROM plant_waterings WHERE plant_id = ?', [id]);
      run('DELETE FROM plants WHERE id = ?', [id]);
    });
    return () => restore(snaps);
  },
};
