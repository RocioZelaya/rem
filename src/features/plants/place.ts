import * as Location from 'expo-location';
import { getKvJson, setKv, useQuery } from '@/db';
import type { DayWeather } from './care';

/** Dónde están las plantas: alcanza con la ubicación aproximada (hemisferio, horas de sol y clima) */
export interface Place {
  lat: number;
  lon: number;
  city: string | null;
  /** true si es la ubicación del teléfono; false = Buenos Aires por defecto */
  gps: boolean;
}

const PLACE = 'plants_place';
const WEATHER = 'plants_weather';
const DEFAULT: Place = { lat: -34.6, lon: -58.4, city: 'Buenos Aires', gps: false };

export const getPlace = () => getKvJson<Place>(PLACE, DEFAULT);
export const usePlace = () => useQuery(getPlace);

/** Pide la ubicación (una vez, aproximada) y la guarda redondeada; si no la da, queda Buenos Aires */
export async function locate(): Promise<Place> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return getPlace();
  const pos =
    (await Location.getLastKnownPositionAsync({ maxAge: 86400000, requiredAccuracy: 5000 })) ??
    (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }));
  const lat = Math.round(pos.coords.latitude * 100) / 100;
  const lon = Math.round(pos.coords.longitude * 100) / 100;
  const [addr] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lon }).catch(() => []);
  const place: Place = { lat, lon, city: addr?.city ?? addr?.subregion ?? addr?.region ?? null, gps: true };
  setKv(PLACE, JSON.stringify(place));
  // el clima guardado era de otro lugar
  setKv(WEATHER, JSON.stringify({ at: 0, days: [] }));
  return place;
}

/* ---------- clima (Open-Meteo: gratis, sin clave) ---------- */

/** Se pide como mucho cada 6 horas */
const WEATHER_MS = 6 * 3600 * 1000;

export const getWeather = () => getKvJson<{ at: number; days: DayWeather[] }>(WEATHER, { at: 0, days: [] }).days;

/** Últimas 2 semanas y la que viene: máxima y lluvia por día */
export async function refreshWeather(force = false) {
  const saved = getKvJson<{ at: number; days: DayWeather[] }>(WEATHER, { at: 0, days: [] });
  if (!force && Date.now() - saved.at < WEATHER_MS) return;
  const { lat, lon } = getPlace();
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,precipitation_sum&past_days=14&forecast_days=7&timezone=auto`;
  try {
    const r = await fetch(url);
    if (!r.ok) return;
    const j = (await r.json()) as { daily?: { time: string[]; temperature_2m_max: (number | null)[]; precipitation_sum: (number | null)[] } };
    const d = j.daily;
    if (!d) return;
    const days = d.time.map((date, i) => ({ date, tmax: d.temperature_2m_max[i] ?? 0, rain: d.precipitation_sum[i] ?? 0 }));
    setKv(WEATHER, JSON.stringify({ at: Date.now(), days }));
  } catch {
    // sin internet: se sigue con lo guardado (o sin ajustes por clima)
  }
}
