/**
 * Racionador de X: una sesión por hora, con tope de tweets y de tiempo.
 * Puro y sin dependencias de la WebView, para poder cambiar la fuente después.
 */
export interface XConfig {
  tweetsPerSession: number;
  sessionSeconds: number;
  cooldownMinutes: number;
}
export const DEFAULT_X_CONFIG: XConfig = { tweetsPerSession: 40, sessionSeconds: 600, cooldownMinutes: 60 };
/** Límites que se pueden elegir en los ajustes */
export const X_LIMITS = { tweets: { min: 10, max: 200, step: 10 }, minutes: { min: 3, max: 30, step: 1 } };

export type XState =
  | { status: 'idle' }
  /** `pausedAt`: el reloj está parado desde ahí (hilo o perfil abierto, X-03) */
  | { status: 'active'; startedAt: number; seen: number; pausedAt?: number }
  | { status: 'locked'; until: number };

export const initialX: XState = { status: 'idle' };

type Active = Extract<XState, { status: 'active' }>;

/**
 * Inicio de la visita descontando la pausa en curso: pausar corre todo el reloj de la visita
 * (el tiempo que queda y el bloqueo de la hora) como si hubiera empezado más tarde.
 */
const effectiveStart = (s: Active, now: number) => s.startedAt + (s.pausedAt !== undefined ? Math.max(0, now - s.pausedAt) : 0);

/** Lleva el estado al presente: desbloquea si ya pasó el tiempo, cierra la sesión si se agotó */
export function normalize(s: XState, now: number, cfg = DEFAULT_X_CONFIG): XState {
  if (s.status === 'locked') return now >= s.until ? initialX : s;
  if (s.status === 'active') {
    const start = effectiveStart(s, now);
    const expired = now - start >= cfg.sessionSeconds * 1000;
    if (expired || s.seen >= cfg.tweetsPerSession) return lockFrom(start, cfg);
  }
  return s;
}

/** Para el reloj de la visita (leer un hilo o un perfil no cuenta). Sin visita en curso no hace nada */
export function pause(s: XState, now: number, cfg = DEFAULT_X_CONFIG): XState {
  const n = normalize(s, now, cfg);
  if (n.status !== 'active' || n.pausedAt !== undefined) return n;
  return { ...n, pausedAt: now };
}

/** Vuelve a correr el reloj: lo pausado se suma al inicio de la visita */
export function resume(s: XState, now: number, cfg = DEFAULT_X_CONFIG): XState {
  if (s.status !== 'active' || s.pausedAt === undefined) return normalize(s, now, cfg);
  return normalize({ status: 'active', seen: s.seen, startedAt: effectiveStart(s, now) }, now, cfg);
}

export const isPaused = (s: XState) => s.status === 'active' && s.pausedAt !== undefined;

/** Hay una cuenta regresiva que avanza: visita en curso sin pausa, o la espera hasta la próxima */
export const clockRunning = (s: XState) => s.status === 'locked' || (s.status === 'active' && s.pausedAt === undefined);

const lockFrom = (startedAt: number, cfg: XConfig): XState => ({
  status: 'locked',
  until: startedAt + cfg.cooldownMinutes * 60000,
});

export function start(s: XState, now: number, cfg = DEFAULT_X_CONFIG): XState {
  const n = normalize(s, now, cfg);
  if (n.status === 'idle') return { status: 'active', startedAt: now, seen: 0 };
  return n;
}

/** La WebView avisa cuántos tweets distintos se vieron en total en la sesión */
export function seen(s: XState, total: number, now: number, cfg = DEFAULT_X_CONFIG): XState {
  if (s.status !== 'active') return normalize(s, now, cfg);
  return normalize({ ...s, seen: Math.max(s.seen, total) }, now, cfg);
}

/** Cerrar la sesión antes de tiempo también consume la hora */
export function end(s: XState, now: number, cfg = DEFAULT_X_CONFIG): XState {
  const n = normalize(s, now, cfg);
  return n.status === 'active' ? lockFrom(effectiveStart(n, now), cfg) : n;
}

export function secondsLeft(s: XState, now: number, cfg = DEFAULT_X_CONFIG): number {
  if (s.status === 'active') return Math.max(0, Math.ceil((effectiveStart(s, now) + cfg.sessionSeconds * 1000 - now) / 1000));
  if (s.status === 'locked') return Math.max(0, Math.ceil((s.until - now) / 1000));
  return 0;
}
