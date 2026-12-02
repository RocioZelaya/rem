import * as X from '../brainrot/xBudget';

describe('xBudget · pausa (X-03)', () => {
  const t0 = 1_000_000;
  const cfg = { tweetsPerSession: 10, sessionSeconds: 180, cooldownMinutes: 60 };
  it('con un hilo abierto el reloj de la visita no corre', () => {
    let s = X.start(X.initialX, t0, cfg);
    s = X.pause(s, t0 + 60_000, cfg);
    expect(X.isPaused(s)).toBe(true);
    // 10 min leyendo el hilo: no se vence la visita de 3 min
    expect(X.normalize(s, t0 + 660_000, cfg).status).toBe('active');
    expect(X.secondsLeft(s, t0 + 660_000, cfg)).toBe(120);
    s = X.resume(s, t0 + 660_000, cfg);
    expect(X.isPaused(s)).toBe(false);
    expect(X.secondsLeft(s, t0 + 660_000, cfg)).toBe(120);
    expect(X.normalize(s, t0 + 660_000 + 119_000, cfg).status).toBe('active');
    expect(X.normalize(s, t0 + 660_000 + 121_000, cfg).status).toBe('locked');
  });
  it('lo pausado corre también el bloqueo de la hora', () => {
    let s = X.pause(X.start(X.initialX, t0, cfg), t0 + 10_000, cfg);
    s = X.resume(s, t0 + 310_000, cfg);
    expect(X.end(s, t0 + 320_000, cfg)).toEqual({ status: 'locked', until: t0 + 300_000 + 3600_000 });
  });
  it('salir con el hilo abierto bloquea descontando la pausa', () => {
    const s = X.pause(X.start(X.initialX, t0, cfg), t0 + 10_000, cfg);
    expect(X.end(s, t0 + 70_000, cfg)).toEqual({ status: 'locked', until: t0 + 60_000 + 3600_000 });
  });
  it('pausar sin visita no hace nada, y pausar dos veces no mueve la marca', () => {
    expect(X.pause(X.initialX, t0, cfg)).toBe(X.initialX);
    const locked = X.end(X.start(X.initialX, t0, cfg), t0, cfg);
    expect(X.pause(locked, t0 + 1000, cfg)).toBe(locked);
    const p = X.pause(X.start(X.initialX, t0, cfg), t0 + 1000, cfg);
    expect(X.pause(p, t0 + 5000, cfg)).toBe(p);
    expect(X.resume(X.initialX, t0, cfg)).toBe(X.initialX);
  });
  it('los tweets vistos siguen contando contra el tope aunque esté pausado', () => {
    const s = X.seen(X.pause(X.start(X.initialX, t0, cfg), t0, cfg), 10, t0 + 1000, cfg);
    expect(s.status).toBe('locked');
  });
});

describe('holdXPause: el reloj siempre se reanuda', () => {
  const kv: Record<string, string> = {};
  let appListener: ((s: string) => void) | null = null;
  const appState = { currentState: 'active' };
  jest.doMock('@/db', () => ({
    getKvJson: (k: string, d: unknown) => (kv[k] ? JSON.parse(kv[k]) : d),
    setKv: (k: string, v: string) => (kv[k] = v),
    useQuery: (fn: () => unknown) => fn(),
  }));
  jest.doMock('react-native', () => ({
    AppState: {
      get currentState() {
        return appState.currentState;
      },
      addEventListener: (_: string, l: (s: string) => void) => {
        appListener = l;
        return { remove: () => (appListener = null) };
      },
    },
  }));
  jest.doMock('expo-router', () => ({ useFocusEffect: () => {} }));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const B = require('../brainrot/useXBudget') as typeof import('../brainrot/useXBudget');
  const state = () => JSON.parse(kv.x_budget) as X.XState;

  it('pausa con el hilo abierto, aguanta varios a la vez y reanuda al cerrar el último', () => {
    kv.x_budget = JSON.stringify(X.start(X.initialX, Date.now()));
    const a = B.holdXPause();
    expect(X.isPaused(state())).toBe(true);
    const b = B.holdXPause(); // un hilo abierto desde un perfil
    a();
    expect(X.isPaused(state())).toBe(true);
    b();
    expect(X.isPaused(state())).toBe(false);
    // soltar dos veces no rompe la cuenta
    b();
    const c = B.holdXPause();
    expect(X.isPaused(state())).toBe(true);
    c();
  });

  it('en segundo plano el reloj corre y al volver se pausa de nuevo', () => {
    const release = B.holdXPause();
    expect(X.isPaused(state())).toBe(true);
    appState.currentState = 'background';
    appListener?.('background');
    expect(X.isPaused(state())).toBe(false);
    appState.currentState = 'active';
    appListener?.('active');
    expect(X.isPaused(state())).toBe(true);
    release();
    expect(X.isPaused(state())).toBe(false);
    expect(appListener).toBeNull();
  });
});

describe('pausa: visitas que arrancan con algo abierto y pausas viejas', () => {
  const kv: Record<string, string> = {};
  jest.resetModules();
  jest.doMock('@/db', () => ({
    getKvJson: (k: string, d: unknown) => (kv[k] ? JSON.parse(kv[k]) : d),
    setKv: (k: string, v: string) => (kv[k] = v),
    useQuery: (fn: () => unknown) => fn(),
  }));
  jest.doMock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) } }));
  jest.doMock('expo-router', () => ({ useFocusEffect: () => {} }));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const B = require('../brainrot/useXBudget') as typeof import('../brainrot/useXBudget');
  const X2 = require('../brainrot/xBudget') as typeof X; // eslint-disable-line @typescript-eslint/no-require-imports

  it('una pausa guardada de antes de cerrar la app se descarta sin regalar el tiempo', () => {
    const now = Date.now();
    // la app se cerró hace 20 min con un hilo abierto, a los 2 min de visita (de 30)
    kv.x_config = JSON.stringify({ sessionSeconds: 1800 });
    kv.x_budget = JSON.stringify({ status: 'active', startedAt: now - 22 * 60_000, seen: 3, pausedAt: now - 20 * 60_000 });
    const release = B.holdXPause();
    const s = JSON.parse(kv.x_budget) as X.XState;
    // el reloj cuenta los 22 min (no 2): quedan ~8 de 30
    expect(X2.secondsLeft(s, Date.now(), { tweetsPerSession: 40, sessionSeconds: 1800, cooldownMinutes: 60 })).toBeLessThanOrEqual(8 * 60);
    expect(B.xPauseHeld()).toBe(true);
    release();
    expect(B.xPauseHeld()).toBe(false);
  });

  it('una visita que arranca con un hilo o perfil abierto arranca pausada', () => {
    const now = Date.now();
    expect(X2.isPaused(B.startX(X2.initialX, now, X2.DEFAULT_X_CONFIG))).toBe(false);
    const release = B.holdXPause();
    expect(X2.isPaused(B.startX(X2.initialX, now, X2.DEFAULT_X_CONFIG))).toBe(true);
    release();
  });
});
