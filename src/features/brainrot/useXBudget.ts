import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { getKvJson, setKv, useQuery } from '@/db';
import * as X from './xBudget';

const KEY = 'x_budget';
const CONFIG_KEY = 'x_config';

export const getXConfig = (): X.XConfig => ({ ...X.DEFAULT_X_CONFIG, ...getKvJson<Partial<X.XConfig>>(CONFIG_KEY, {}) });
export const saveXConfig = (patch: Partial<X.XConfig>) => setKv(CONFIG_KEY, JSON.stringify({ ...getXConfig(), ...patch }));
export const useXConfig = () => useQuery(getXConfig);

/**
 * Estado del racionador compartido por todas las pantallas (feed, x-session, hilos y perfiles):
 * así la pausa de un hilo no la pisa el feed que sigue montado debajo.
 */
let current: X.XState | null = null;
const listeners = new Set<() => void>();
/** Hilos y perfiles abiertos ahora que paran el reloj (X-03) */
let pauses = 0;

function load(): X.XState {
  const now = Date.now();
  const cfg = getXConfig();
  const s = X.normalize(getKvJson<X.XState>(KEY, X.initialX), now, cfg);
  // una pausa guardada sin nada abierto (la app se cerró con un hilo abierto) no queda colgada
  // ni regala el tiempo que la app estuvo cerrada: se descarta el tramo pausado. No se escribe acá
  // (se lee durante el dibujo): el próximo cambio lo guarda, y mientras tanto cada lectura da lo mismo
  if (pauses === 0 && s.status === 'active' && s.pausedAt !== undefined) {
    return X.normalize({ status: 'active', startedAt: s.startedAt, seen: s.seen }, now, cfg);
  }
  return s;
}

const get = () => (current ??= load());

function commit(next: X.XState) {
  if (next === current) return;
  current = next;
  setKv(KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

function applyX(fn: (s: X.XState, now: number, cfg: X.XConfig) => X.XState) {
  commit(fn(get(), Date.now(), getXConfig()));
}

/** Vuelve a leer de la base (otra parte de la app pudo cambiarlo) */
function reload() {
  current = load();
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Hay un hilo, perfil o guardados abierto que para el reloj */
export const xPauseHeld = () => pauses > 0;

/** La visita de esta hora ya se usó (en ese caso no se lee X ni en segundo plano) */
export const xLocked = () => {
  const s = X.normalize(get(), Date.now(), getXConfig());
  return s.status === 'locked';
};

/**
 * Para el reloj de la visita mientras algo está abierto (un hilo, un perfil) y lo devuelve al soltarlo.
 * Con la app en segundo plano el reloj corre como siempre; al volver se pausa de nuevo.
 * Devuelve la función que la suelta (sirve directo como limpieza de un efecto).
 */
export function holdXPause(): () => void {
  let held = false;
  const acquire = () => {
    if (held) return;
    held = true;
    // se lee antes de contar la pausa: así una pausa vieja guardada (de antes de cerrar la app) se descarta
    get();
    if (pauses++ === 0) applyX(X.pause);
  };
  const release = () => {
    if (!held) return;
    held = false;
    if (--pauses === 0) applyX(X.resume);
  };
  if (AppState.currentState !== 'background') acquire();
  const sub = AppState.addEventListener('change', (s) => (s === 'active' ? acquire() : s === 'background' ? release() : undefined));
  return () => {
    sub.remove();
    release();
  };
}

/** En una pantalla: el reloj está parado mientras se la ve (se suelta al irse a otra o volver atrás) */
export function useXPauseWhileFocused(enabled = true) {
  useFocusEffect(useCallback(() => (enabled ? holdXPause() : undefined), [enabled]));
}

/** Arrancar la visita: si en ese momento hay algo abierto que para el reloj, arranca pausada */
export const startX = (s: X.XState, now: number, cfg: X.XConfig) => {
  const next = X.start(s, now, cfg);
  return pauses > 0 ? X.pause(next, now, cfg) : next;
};

/** Estado del racionador de X, persistido y con reloj de 1 s */
export function useXBudget() {
  const config = useXConfig();
  const state = useSyncExternalStore(subscribe, get);
  const [now, setNow] = useState(Date.now());

  const [focused, setFocused] = useState(false);
  // Otra pantalla puede haber cambiado el estado: se relee al volver
  useFocusEffect(
    useCallback(() => {
      reload();
      setNow(Date.now());
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  // El reloj de 1 s corre solo si hay una cuenta regresiva a la vista (visita en curso sin pausa, o esperando la próxima):
  // la tab de brainrot queda montada debajo de las otras y antes se redibujaba cada segundo igual (PEN-07)
  const ticking = focused && X.clockRunning(state);
  useEffect(() => {
    if (!ticking) return;
    const tick = () => {
      if (AppState.currentState !== 'active') return;
      setNow(Date.now());
      applyX(X.normalize);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [ticking]);

  return {
    state,
    config,
    paused: X.isPaused(state),
    secondsLeft: X.secondsLeft(state, now, config),
    /** Tweets que todavía se pueden ver en esta visita */
    remaining: state.status === 'active' ? Math.max(0, config.tweetsPerSession - state.seen) : state.status === 'idle' ? config.tweetsPerSession : 0,
    start: () => applyX(startX),
    seen: (total: number) => applyX((s, n, c) => X.seen(s, total, n, c)),
    end: () => applyX(X.end),
    pause: () => applyX(X.pause),
    resume: () => applyX(X.resume),
  };
}

export const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
