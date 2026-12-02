/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
jest.mock('@/db', () => ({ getKv: () => null }));
const mockCycle = jest.fn();
const mockWell = jest.fn();
jest.mock('@/features/cycle/healthConnect', () => ({ CYCLE_SYNC_KEY: 'c', syncHealthConnect: () => mockCycle() }));
jest.mock('@/features/gains/health', () => ({ WELLNESS_SYNC_KEY: 'w', syncWellness: () => mockWell() }));

import { syncIfStale } from '../health/autoSync';

describe('salud en la tarea de fondo: los errores llegan a sync_errors', () => {
  it('un error de lectura se tira (después de intentar las dos)', async () => {
    mockCycle.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Protected health data is inaccessible' });
    mockWell.mockResolvedValueOnce({ ok: true, days: 3, types: {} });
    await expect(syncIfStale()).rejects.toThrow('ciclo: Protected health data is inaccessible');
    expect(mockWell).toHaveBeenCalled();
  });

  it('sin permiso o sin Health Connect no es un error', async () => {
    mockCycle.mockResolvedValueOnce({ ok: false, reason: 'denied' });
    mockWell.mockResolvedValueOnce({ ok: false, reason: 'unavailable' });
    await expect(syncIfStale()).resolves.toBeUndefined();
  });
});
