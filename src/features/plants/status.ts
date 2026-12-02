import { useMemo } from 'react';
import { useQuery } from '@/db';
import { plants, type PlantRow } from '@/db/plants';
import { dayKey } from '@/lib/dates';
import { facingShift, isFacing, nextWatering, seasonOf, type DayWeather, type Facing } from './care';
import { speciesById, type Species } from './catalog';
import { getWeather, usePlace } from './place';

/** Cada cuánto regar si es una planta cargada a mano sin dato */
const DEFAULT_EVERY = 7;

export interface PlantStatus {
  plant: PlantRow;
  species: Species | null;
  /** días entre riegos en esta estación */
  every: number;
  last: string;
  due: string;
  inDays: number;
  /** llovió (cuenta como riego, solo afuera) */
  rained: string | null;
  /** hay calor: se adelantó un día */
  hot: boolean;
  /** orientación de la ventana (PLA-06) */
  facing: Facing | null;
  /** días que movió el riego la orientación (−1 al sol, +1 a la sombra) */
  shift: number;
}

export function plantStatus(plant: PlantRow, today: string, south: boolean, weather: DayWeather[]): PlantStatus {
  const species = speciesById(plant.species_id);
  const every = plant.water_days ?? species?.water[seasonOf(today, south)] ?? DEFAULT_EVERY;
  const last = plant.last_watered ?? dayKey(new Date(plant.created_at));
  const facing = isFacing(plant.facing) ? plant.facing : null;
  const shift = facingShift(facing, south, every);
  return { plant, species, every, last, facing, ...nextWatering({ last, every, outdoor: !!plant.outdoor, weather, today, shift }) };
}

/** Todas las plantas con su próximo riego, primero las que toca regar */
export function usePlantStatuses(today: string): PlantStatus[] {
  const list = useQuery(() => plants.list());
  const place = usePlace();
  const weather = useQuery(getWeather);
  return useMemo(
    () => list.map((p) => plantStatus(p, today, place.lat < 0, weather)).sort((a, b) => a.due.localeCompare(b.due)),
    [list, today, place.lat, weather],
  );
}
