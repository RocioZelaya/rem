/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
// Un toque = una apertura (DIS-12): sheets, pantallas y presionables ignoran el toque repetido
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));

import { closeSheet, openSheet, REPEAT_OPEN_MS, useSheetStore } from '@/components/sheets/store';
import { PUSH_GUARD_MS, safePush } from '@/lib/nav';
import { TAP_THROTTLE_MS, throttleTap } from '@/lib/tap';

const now = jest.spyOn(Date, 'now');
let t = 1_000_000;
const advance = (ms: number) => {
  t += ms;
  now.mockReturnValue(t);
};

beforeEach(() => {
  advance(10_000);
  useSheetStore.setState({ stack: [] });
  mockPush.mockClear();
});

describe('sheets', () => {
  it('dos aperturas seguidas abren una sola; la repetida avisa su cierre', () => {
    const a = openSheet(() => null);
    const dismissed = jest.fn();
    advance(50);
    const b = openSheet(() => null, { onDismiss: dismissed });
    expect(b).toBe(a);
    expect(dismissed).toHaveBeenCalledTimes(1);
    expect(useSheetStore.getState().stack).toHaveLength(1);
  });
  it('pasado el margen, sí abre otra encima', () => {
    openSheet(() => null);
    advance(REPEAT_OPEN_MS + 1);
    openSheet(() => null);
    expect(useSheetStore.getState().stack).toHaveLength(2);
  });
  it('si la anterior se está cerrando (elegir una opción que abre otra), abre la nueva enseguida', () => {
    const a = openSheet(() => null);
    advance(50);
    closeSheet(a);
    openSheet(() => null);
    expect(useSheetStore.getState().stack).toHaveLength(2);
  });
});

describe('pantallas', () => {
  it('un segundo push durante la transición se ignora', () => {
    expect(safePush('/x-saved')).toBe(true);
    advance(100);
    expect(safePush('/x-saved')).toBe(false);
    expect(mockPush).toHaveBeenCalledTimes(1);
    advance(PUSH_GUARD_MS);
    expect(safePush('/x-profile')).toBe(true);
    expect(mockPush).toHaveBeenCalledTimes(2);
  });
});

describe('presionables', () => {
  it('dos toques juntos al mismo botón cuentan como uno', () => {
    const fn = jest.fn();
    const tap = throttleTap(fn, { at: 0 })!;
    tap();
    advance(80);
    tap();
    expect(fn).toHaveBeenCalledTimes(1);
    advance(TAP_THROTTLE_MS);
    tap();
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it('sin onPress no inventa uno', () => {
    expect(throttleTap(undefined, { at: 0 })).toBeUndefined();
  });
});
