/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
jest.mock('@kingstinct/react-native-healthkit', () => ({
  isHealthDataAvailable: jest.fn(() => true),
  getRequestStatusForAuthorization: jest.fn(async () => 2),
  requestAuthorization: jest.fn(async () => true),
  authorizationStatusFor: jest.fn(() => 2),
  queryCategorySamples: jest.fn(async () => [] as unknown[]),
  queryQuantitySamples: jest.fn(async () => [] as unknown[]),
  queryStatisticsCollectionForQuantity: jest.fn(async () => [] as unknown[]),
  saveCategorySample: jest.fn(async () => undefined),
  deleteObjects: jest.fn(async () => 0),
}));

// el adaptador de iOS directo (jest-expo resuelve .ios.ts, pero así no depende de eso)
import { aggregateGroupByPeriod, can, connect, insertRecords, readAll, allTime } from '../health/hc.ios';

type Fn = jest.Mock<any, any[]>;
const mockHk = jest.requireMock<Record<string, Fn>>('@kingstinct/react-native-healthkit');

beforeEach(() => jest.clearAllMocks());

describe('Apple Salud con la interfaz de Health Connect (hc.ios.ts)', () => {
  it('sin preguntar (sincronización automática) y sin permisos pedidos todavía: no lee nada ni muestra diálogos', async () => {
    mockHk.getRequestStatusForAuthorization.mockResolvedValueOnce(1).mockResolvedValueOnce(1);
    const r = await connect([{ accessType: 'read', recordType: 'MenstruationFlow' }], false);
    expect(mockHk.requestAuthorization).not.toHaveBeenCalled();
    expect('granted' in r && can(r.granted, 'MenstruationFlow')).toBe(false);
  });

  it('con prompt pide lectura y escritura con los tipos de HealthKit', async () => {
    mockHk.getRequestStatusForAuthorization.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    const r = await connect(
      [
        { accessType: 'read', recordType: 'MenstruationFlow' },
        { accessType: 'read', recordType: 'MenstruationPeriod' },
        { accessType: 'write', recordType: 'MenstruationPeriod' },
      ],
      true,
    );
    expect(mockHk.requestAuthorization).toHaveBeenCalledWith({
      toRead: ['HKCategoryTypeIdentifierMenstrualFlow'],
      toShare: ['HKCategoryTypeIdentifierMenstrualFlow'],
    });
    if (!('granted' in r)) throw new Error('sin permisos');
    expect(can(r.granted, 'MenstruationFlow')).toBe(true);
    expect(can(r.granted, 'MenstruationPeriod', 'write')).toBe(true);
    expect(can(r.granted, 'ReadHealthDataHistory')).toBe(true);
  });

  it('un tipo nuevo sin preguntar (relaciones) no corta la lectura de los que ya se preguntaron', async () => {
    // todos juntos: falta preguntar; de a uno: el flujo ya se preguntó, las relaciones no
    mockHk.getRequestStatusForAuthorization.mockResolvedValueOnce(1).mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    const r = await connect(
      [
        { accessType: 'read', recordType: 'MenstruationFlow' },
        { accessType: 'read', recordType: 'SexualActivity' },
      ],
      false,
    );
    if (!('granted' in r)) throw new Error('sin permisos');
    expect(can(r.granted, 'MenstruationFlow')).toBe(true);
    expect(can(r.granted, 'SexualActivity')).toBe(false);
  });

  it('relaciones: la protección viene en la metadata y se escribe igual', async () => {
    mockHk.queryCategorySamples.mockResolvedValueOnce([
      { startDate: new Date('2026-10-01T15:00:00Z'), endDate: new Date('2026-10-01T15:00:00Z'), value: 0, metadata: { HKSexualActivityProtectionUsed: false } },
      { startDate: new Date('2026-10-02T15:00:00Z'), endDate: new Date('2026-10-02T15:00:00Z'), value: 0, metadata: { HKSexualActivityProtectionUsed: true } },
      { startDate: new Date('2026-10-03T15:00:00Z'), endDate: new Date('2026-10-03T15:00:00Z'), value: 0 },
    ]);
    const recs = await readAll('SexualActivity', allTime());
    expect(recs.map((x) => x.protectionUsed)).toEqual([2, 1, 0]);
    expect(mockHk.queryCategorySamples.mock.calls[0][0]).toBe('HKCategoryTypeIdentifierSexualActivity');

    await insertRecords([{ recordType: 'SexualActivity', time: '2026-10-01T15:00:00.000Z', protectionUsed: 2, metadata: { clientRecordId: 'rem-sex-2026-10-01' } }]);
    expect(mockHk.deleteObjects.mock.calls[0][0]).toBe('HKCategoryTypeIdentifierSexualActivity');
    expect(mockHk.saveCategorySample).toHaveBeenCalledWith('HKCategoryTypeIdentifierSexualActivity', 0, expect.any(Date), expect.any(Date), {
      rem_period: 'rem-sex-2026-10-01',
      HKSexualActivityProtectionUsed: false,
    });
  });

  it('sin Apple Salud: no disponible', async () => {
    mockHk.isHealthDataAvailable.mockReturnValueOnce(false);
    expect(await connect([], true)).toEqual({ reason: 'unavailable' });
  });

  it('al leer ignora lo que escribió rem', async () => {
    mockHk.queryCategorySamples.mockResolvedValueOnce([
      { startDate: new Date('2026-10-01T03:00:00Z'), endDate: new Date('2026-10-01T03:00:00Z'), value: 2, sourceRevision: { source: { bundleIdentifier: 'app.rem.personal' } } },
      { startDate: new Date('2026-10-02T03:00:00Z'), endDate: new Date('2026-10-02T03:00:00Z'), value: 2, sourceRevision: { source: { bundleIdentifier: 'com.flo' } } },
    ]);
    const recs = await readAll('MenstruationFlow', allTime());
    expect(recs).toHaveLength(1);
    expect(mockHk.queryCategorySamples.mock.calls[0]).toEqual(['HKCategoryTypeIdentifierMenstrualFlow', expect.objectContaining({ limit: 0 })]);
  });

  it('pasos por día con la forma de aggregateGroupByPeriod', async () => {
    mockHk.queryStatisticsCollectionForQuantity.mockResolvedValueOnce([{ startDate: new Date('2026-10-01T03:00:00Z'), sumQuantity: { quantity: 8400, unit: 'count' } }]);
    const days = await aggregateGroupByPeriod({
      recordType: 'Steps',
      timeRangeFilter: { operator: 'between', startTime: '2026-10-01T03:00:00Z', endTime: '2026-10-02T03:00:00Z' },
      timeRangeSlicer: { period: 'DAYS', length: 1 },
    });
    expect(days).toEqual([{ result: { COUNT_TOTAL: 8400 }, startTime: '2026-10-01T03:00:00.000Z' }]);
  });

  it('escribir una regla: borra la versión anterior y guarda un día de flujo por día', async () => {
    await insertRecords([
      {
        recordType: 'MenstruationPeriod',
        startTime: new Date('2026-10-30T00:00:00').toISOString(),
        endTime: new Date('2026-11-01T23:59:59').toISOString(),
        metadata: { clientRecordId: 'rem-period-7' },
      },
    ]);
    expect(mockHk.deleteObjects).toHaveBeenCalledWith('HKCategoryTypeIdentifierMenstrualFlow', {
      metadata: { withMetadataKey: 'rem_period', operatorType: 4, value: 'rem-period-7' },
    });
    expect(mockHk.saveCategorySample).toHaveBeenCalledTimes(3);
    const calls = mockHk.saveCategorySample.mock.calls as unknown as unknown[][];
    expect(calls.map((c) => (c[4] as { HKMenstrualCycleStart: boolean }).HKMenstrualCycleStart)).toEqual([true, false, false]);
  });

  it('si borrar la versión anterior falla (no había nada), igual escribe la regla', async () => {
    mockHk.deleteObjects.mockRejectedValueOnce(new Error('no objects'));
    await insertRecords([
      { recordType: 'MenstruationPeriod', startTime: new Date('2026-10-30T00:00:00').toISOString(), endTime: new Date('2026-10-30T23:59:59').toISOString(), metadata: { clientRecordId: 'rem-period-8' } },
    ]);
    expect(mockHk.saveCategorySample).toHaveBeenCalledTimes(1);
  });
});
