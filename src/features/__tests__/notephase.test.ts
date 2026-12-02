import { notePhase, writtenOn } from '../cycle/notePhase';
import { predict, type Period } from '../cycle/predict';

// NOT-09: la fase sale del día en que se escribió
const P = (start: string, end: string): Period => ({ start, end });
const periods = [P('2026-08-01', '2026-08-05'), P('2026-08-29', '2026-09-02'), P('2026-09-26', '2026-09-30'), P('2026-10-24', '2026-10-28')];
const pred = predict(periods, '2026-11-05');
const at = (k: string) => new Date(`${k}T15:00:00`).getTime();

describe('fase automática de notas', () => {
  it('diario y sueños usan su día; las notas, el día en que se crearon', () => {
    expect(writtenOn({ kind: 'diary', entry_date: '2026-10-01', created_at: at('2026-11-05') })).toBe('2026-10-01');
    expect(writtenOn({ kind: 'note', entry_date: null, created_at: at('2026-11-05') })).toBe('2026-11-05');
  });

  it('calcula la fase de ese día', () => {
    expect(notePhase({ kind: 'dream', entry_date: '2026-10-25', created_at: 0 }, periods, pred)).toBe('menstrual');
    expect(notePhase({ kind: 'note', entry_date: null, created_at: at('2026-10-20') }, periods, pred)).toBe('lutea');
    expect(notePhase({ kind: 'checklist', entry_date: null, created_at: at('2026-10-02') }, periods, pred)).toBe('folicular');
  });

  it('antes de la primera regla no hay fase', () => {
    expect(notePhase({ kind: 'diary', entry_date: '2026-01-10', created_at: 0 }, periods, pred)).toBeNull();
  });
});

describe('fase del ciclo actual igual que el encabezado', () => {
  it('con la ovulación detectada, phaseOn coincide con currentPhase', () => {
    const lh = [{ date: '2026-11-03', kind: 'lh' as const, value: 1 }];
    const pred2 = predict(periods, '2026-11-08', lh)!;
    expect(pred2.currentPhase).toBe('lutea');
    expect(notePhase({ kind: 'diary', entry_date: '2026-11-08', created_at: 0 }, periods, pred2)).toBe(pred2.currentPhase);
  });
});
