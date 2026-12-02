/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
jest.mock('@/db', () => ({ getKvJson: jest.fn(), setKv: jest.fn(), useQuery: jest.fn(), initDb: jest.fn() }));
jest.mock('@/db/plants', () => ({ plants: { list: () => [] } }));
jest.mock('../notify/scheduler', () => ({ notifyNow: jest.fn(), rescheduleAll: jest.fn() }));
jest.mock('expo-background-task', () => ({}));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('@/features/health/autoSync', () => ({ syncIfStale: jest.fn() }));
jest.mock('@/features/plants/place', () => ({ refreshWeather: jest.fn() }));

import { at, MAX_PLANNED, planNotifications, type PlanInput } from '../notify/plan';
import { DEFAULT_PREFS, type NotifyPrefs } from '../notify/prefs';
import { getKvJson, setKv } from '@/db';
import { notifyIgThreads, toNotify } from '../notify/ig';
import { notifyNow } from '../notify/scheduler';
import { parseIgTokens, toNotifyThreads } from '../notify/igInbox';
import { noteErrors, SYNC_ERRORS } from '../notify/task';
import { fontOf, hitsText, textLook } from '../brainrot/storyText';

const allOn: NotifyPrefs = {
  fridgle: { on: true, at: '20:00' },
  calendar: { on: true, defaultRemind: 30 },
  dailies: { on: true },
  ig: { on: true },
  plants: { on: true, at: '09:00' },
  cycle: { on: true, daysBefore: 2, ovulation: true },
};

const base = (patch: Partial<PlanInput> = {}): PlanInput => ({
  now: new Date(2026, 10, 2, 8, 0),
  today: '2026-11-02',
  days: 3,
  prefs: allOn,
  events: [],
  dailies: {},
  fridglePlayedToday: false,
  plantsDue: {},
  cycle: null,
  ...patch,
});

describe('avisos: plan', () => {
  it('todo apagado por defecto no programa nada', () => {
    expect(planNotifications(base({ prefs: DEFAULT_PREFS, plantsDue: { '2026-11-02': ['potus'] } }))).toEqual([]);
  });

  it('fridgle todos los días a la hora, salvo hoy si ya jugó', () => {
    const ids = planNotifications(base({ fridglePlayedToday: true })).filter((p) => p.id.startsWith('fridgle')).map((p) => p.id);
    expect(ids).toEqual(['fridgle:2026-11-03', 'fridgle:2026-11-04']);
  });

  it('eventos: minutos antes, a la hora, todo el día y el día antes', () => {
    const plan = planNotifications(
      base({
        events: [
          { id: 'a', title: 'doctora', kind: 'cita', on: '2026-11-02', time: '15:00', remind: 30 },
          { id: 'b', title: 'cumple', kind: 'evento', on: '2026-11-03', time: null, remind: 0 },
          { id: 'c', title: 'viaje', kind: 'evento', on: '2026-11-04', time: null, remind: 1440 },
          { id: 'd', title: 'sin aviso', kind: 'evento', on: '2026-11-02', time: '12:00', remind: null },
        ],
      }),
    ).filter((p) => p.id.startsWith('event'));
    expect(plan.map((p) => [p.id, p.at, p.body])).toEqual([
      ['event:a:2026-11-02', at('2026-11-02', '14:30'), 'cita en 30 min · 15:00'],
      ['event:b:2026-11-03', at('2026-11-03', '09:00'), 'evento hoy'],
      ['event:c:2026-11-04', at('2026-11-03', '09:00'), 'evento mañana'],
    ]);
  });

  it('dailies: solo con hora y si falta algo', () => {
    const plan = planNotifications(
      base({
        dailies: {
          '2026-11-02': [
            { key: 'meds:21:00', title: 'pastillas', remindAt: '21:00', pending: ['hierro', 'vitamina D'] },
            { key: 'n1', title: 'skincare', remindAt: '22:00', pending: [] },
            { key: 'n2', title: 'casa', remindAt: null, pending: ['barrer'] },
          ],
        },
      }),
    ).filter((p) => p.id.startsWith('daily'));
    expect(plan.map((p) => [p.id, p.body])).toEqual([['daily:meds:21:00:2026-11-02', 'te falta: hierro y vitamina D']]);
  });

  it('riego y ciclo', () => {
    const plan = planNotifications(base({ plantsDue: { '2026-11-03': ['potus', 'monstera'] }, cycle: { nextPeriod: '2026-11-10', ovulation: '2026-11-26' } }));
    expect(plan.find((p) => p.id === 'plants:2026-11-03')?.body).toBe('toca regar potus y monstera 🌱');
    expect(plan.find((p) => p.id.startsWith('period'))).toMatchObject({ at: at('2026-11-08', '10:00'), body: 'te vendría la regla en 2 días' });
    expect(plan.find((p) => p.id.startsWith('ovulation'))?.at).toBe(at('2026-11-26', '10:00'));
  });

  it('lo que ya pasó no se programa y hay un tope', () => {
    const late = planNotifications(base({ now: new Date(2026, 10, 2, 21, 0), days: 1 }));
    expect(late.find((p) => p.id === 'fridgle:2026-11-02')).toBeUndefined();
    const many = planNotifications(
      base({ days: 14, events: Array.from({ length: 80 }, (_, n) => ({ id: `e${n}`, title: 'x', kind: 'evento' as const, on: '2026-11-05', time: '12:00', remind: 0 })) }),
    );
    expect(many).toHaveLength(MAX_PLANNED);
  });
});

describe('avisos: Instagram', () => {
  const t = { id: 'c1', key: 'c1', name: 'juli', preview: 'hola', lastMsgAt: 100, incoming: true };
  it('avisa lo nuevo de otra persona que no viste ni se avisó', () => {
    expect(toNotify([t], {}, {}, null)).toHaveLength(1);
    expect(toNotify([t], { c1: 100 }, {}, null)).toHaveLength(0);
    expect(toNotify([t], {}, { c1: 100 }, null)).toHaveLength(0);
    expect(toNotify([t], {}, {}, 'c1')).toHaveLength(0);
    expect(toNotify([{ ...t, incoming: false }], {}, {}, null)).toHaveLength(0);
    // un chat que la app todavía no conoce (sin id) también avisa
    expect(toNotify([{ ...t, id: null }], {}, {}, null)).toHaveLength(1);
  });

  it('saca los tokens de la web del HTML de instagram.com', () => {
    const html =
      'x["DTSGInitialData",[],{"token":"AbC:1"},1]y["LSD",[],{"token":"lsd9"},2]z"csrf_token":"cs7"' +
      '["RelayAPIConfigDefaults",[],{"accessToken":"","actorID":"1784","customHeaders":{"X-IG-App-ID":"1217981644879628","X-IG-D":"www"}}]';
    expect(parseIgTokens(html)).toEqual({ dtsg: 'AbC:1', lsd: 'lsd9', csrf: 'cs7', appId: '1217981644879628', actor: '1784' });
    expect(parseIgTokens('<html>login</html>')).toBeNull();
  });

  it('los chats de la bandeja avisan con el id de la app y solo lo que no es tuyo', () => {
    const chat = { id: '1166', fbid: '5166', name: 'juli', preview: 'hola!', at: 2, lastMsgAt: 1, unread: true, avatar: null, group: false };
    expect(toNotifyThreads([chat, { ...chat, id: '2', preview: 'vos: chau' }])).toEqual([
      { id: '1166', key: '1166', name: 'juli', preview: 'hola!', lastMsgAt: 1, incoming: true },
      { id: '2', key: '2', name: 'juli', preview: 'vos: chau', lastMsgAt: 1, incoming: false },
    ]);
  });

  describe('sin avisos repetidos', () => {
    let kv: Record<string, string>;
    beforeEach(() => {
      kv = { notify_prefs: JSON.stringify({ ig: { on: true } }), ig_notified: '{}' };
      (getKvJson as jest.Mock).mockImplementation((k: string, fb: unknown) => (kv[k] ? JSON.parse(kv[k]) : fb));
      (setKv as jest.Mock).mockImplementation((k: string, v: string) => (kv[k] = v));
      (notifyNow as jest.Mock).mockReset().mockResolvedValue(undefined);
    });

    it('el mismo mensaje por la revisión de fondo y por la bandeja de la app avisa una vez', async () => {
      const t = { id: '1166', key: '1166', name: 'juli', preview: 'hola!', lastMsgAt: 1700000000000, incoming: true };
      await notifyIgThreads([t]);
      await notifyIgThreads([t]);
      expect(notifyNow).toHaveBeenCalledTimes(1);
    });

    it('un chat sin id de la app (mismo nombre) no avisa dos veces', async () => {
      await notifyIgThreads([{ id: null, key: 'otra-clave', name: 'juli', preview: 'hola!', lastMsgAt: 1700000000000, incoming: true }]);
      await notifyIgThreads([{ id: '1166', key: '1166', name: 'juli', preview: 'hola!', lastMsgAt: 1700000000000, incoming: true }]);
      expect(notifyNow).toHaveBeenCalledTimes(1);
    });

    it('un mensaje más nuevo del mismo chat sí avisa', async () => {
      const t = { id: '17846', key: '17846', name: 'juli', preview: 'hola!', lastMsgAt: 100, incoming: true };
      await notifyIgThreads([t]);
      await notifyIgThreads([{ ...t, preview: 'che', lastMsgAt: 200 }]);
      expect(notifyNow).toHaveBeenCalledTimes(2);
    });

    it('anota el último error de la sincronización y lo borra cuando sale bien', async () => {
      await noteErrors('ig', 'servicio', () => Promise.reject(new Error('la bandeja de Instagram respondió 401')));
      expect(JSON.parse(kv[SYNC_ERRORS]).ig).toMatchObject({ where: 'servicio', message: 'la bandeja de Instagram respondió 401' });
      await noteErrors('ig', 'rem abierta', async () => {});
      expect(JSON.parse(kv[SYNC_ERRORS]).ig).toBeUndefined();
    });
  });
});

describe('editor de stories', () => {
  it('los textos viejos usan la fuente de su estilo', () => {
    expect(fontOf({ style: 'neon' })).toBe('quicksand');
    expect(fontOf({ style: 'clasico' })).toBe('nunito');
    expect(fontOf({ style: 'clasico', font: 'maquina' })).toBe('maquina');
    expect(textLook({ style: 'fondo', color: '#FFFFFF', align: 'center', font: 'maquina' }).text.fontFamily).toBe('CourierPrime_700Bold');
  });

  it('toca un texto girado y agrandado, con margen para el dedo', () => {
    const b = { x: 100, y: 100, w: 100, h: 40, scale: 2, rotation: Math.PI / 2 };
    // girado 90°: ahora es alto (80 de ancho, 200 de alto)
    expect(hitsText(100, 190, b, 0)).toBe(true);
    expect(hitsText(190, 100, b, 0)).toBe(false);
    expect(hitsText(150, 100, b, 20)).toBe(true);
  });
});

describe('mascotita', () => {
  it('junta los pixeles de cada fila en tiras y todos los cuadros miden igual', () => {
    const { PET, toRects, PALETTE } = jest.requireActual('../pet/sprites') as typeof import('../pet/sprites');
    expect(toRects(['XX.E', '.DDD'])).toEqual([
      { x: 0, y: 0, w: 2, color: PALETTE.X },
      { x: 3, y: 0, w: 1, color: PALETTE.E },
      { x: 1, y: 1, w: 3, color: PALETTE.D },
    ]);
    for (const frame of Object.values(PET)) {
      expect(frame).toHaveLength(PET.idle.length);
      for (const row of frame) expect(row).toHaveLength(16);
    }
  });
});
