/* Montos en los dos idiomas: castellano "$12.300,50", inglés "$12,300.50" */
import { money, parseMoney } from '@/features/girlmath/balances';
import { setLang } from '@/i18n';
import { describe as describeRule } from '@/lib/recurrence';
import { statusLabel, currentPeriod } from '@/features/fixed/period';

afterEach(() => setLang('es'));

describe('money en inglés', () => {
  beforeEach(() => setLang('en'));

  it('formatea con coma de miles y punto decimal', () => {
    expect(money(12300.5)).toBe('$12,300.50');
    expect(money(12300)).toBe('$12,300');
    expect(money(1234567.05)).toBe('$1,234,567.05');
    expect(money(-4100)).toBe('-$4,100');
    expect(money(0.5)).toBe('$0.50');
  });

  it('interpreta montos escritos en inglés', () => {
    expect(parseMoney('12,300.50')).toBe(12300.5);
    expect(parseMoney('12300.5')).toBe(12300.5);
    expect(parseMoney('12300')).toBe(12300);
    expect(parseMoney('$1,234,567')).toBe(1234567);
    expect(parseMoney('0.99')).toBe(0.99);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
  });

  it('traduce frecuencias y períodos', () => {
    expect(describeRule({ freq: 'weekly', interval: 2, weekdays: [0, 2] }, '2026-11-02')).toBe('every 2 weeks: Monday and Wednesday');
    expect(statusLabel(currentPeriod('monthly', '2026-11-01', '2026-11-04'), null)).toBe('this month · unpaid');
    expect(statusLabel(currentPeriod('monthly', '2026-11-01', '2026-11-04'), '2026-11-03')).toBe('paid Nov 3 · next in December');
  });
});

describe('money en castellano (como siempre)', () => {
  it('formatea y lee igual que antes', () => {
    expect(money(12300.5)).toBe('$12.300,50');
    expect(money(12300)).toBe('$12.300');
    expect(parseMoney('12.300,50')).toBe(12300.5);
    expect(parseMoney('12300.5')).toBe(12300.5);
    expect(parseMoney('12.300')).toBe(12300);
    expect(statusLabel(currentPeriod('monthly', '2026-11-01', '2026-11-04'), '2026-11-03')).toBe('pagado el 3 de nov · próximo en diciembre');
  });
});
