import { Text, View } from 'react-native';
import { IconButton } from './Button';
import { Chip, ChipRow, ChipOption } from './Chip';
import { dateLabel, pickDate } from './DateTimeFields';
import { Press } from './Press';
import { Label, Muted } from './Text';
import { addDaysKey } from '@/lib/dates';
import { msg, t } from '@/i18n';
import { describe, type Freq, type Rule, weekdayOf } from '@/lib/recurrence';
import { colors, fonts } from '@/theme/tokens';

const FREQ_VALUES: Freq[] = ['none', 'daily', 'weekly', 'monthly', 'yearly'];
const freqs = (): ChipOption<Freq>[] => FREQ_VALUES.map((value) => ({ value, label: t(`money.recurrence.freqs.${value}`) }));

/** "día" / "días" según el intervalo */
const unit = (freq: Freq, n: number) => (freq === 'none' ? '' : t(`money.recurrence.units.${freq}`, { count: n }));

/**
 * Elige la frecuencia de algo que se repite. Lo usan eventos, checklists fijadas y medicamentos.
 * `readOnly` (DIS-13): solo el resumen ("se repite: todos los lunes"); sin repetición no se muestra.
 */
export function RecurrencePicker({ rule, onChange, start, allowNone = true, label = t('money.recurrence.label'), readOnly }: {
  rule: Rule;
  onChange: (r: Rule) => void;
  start: string;
  allowNone?: boolean;
  label?: string;
  readOnly?: boolean;
}) {
  const set = (patch: Partial<Rule>) => onChange({ ...rule, ...patch });
  const weekdays = rule.weekdays?.length ? rule.weekdays : [weekdayOf(start)];
  const toggleDay = (d: number) => {
    const next = weekdays.includes(d) ? weekdays.filter((x) => x !== d) : [...weekdays, d];
    set({ weekdays: next.length ? next.sort() : weekdays });
  };

  if (readOnly) {
    if (rule.freq === 'none') return null;
    return (
      <View style={{ gap: 6 }}>
        <Label>{label}</Label>
        <Muted style={{ fontSize: 15, color: colors.ink }}>{describe({ ...rule, weekdays }, start)}</Muted>
      </View>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <Label>{label}</Label>
      <ChipRow
        small
        options={allowNone ? freqs() : freqs().filter((f) => f.value !== 'none')}
        value={rule.freq}
        onChange={(freq) => set({ freq, weekdays: freq === 'weekly' ? weekdays : undefined })}
      />

      {rule.freq === 'weekly' && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {msg().money.recurrence.letters.map((l, d) => {
            const on = weekdays.includes(d);
            return (
              <Press
                key={d}
                onPress={() => toggleDay(d)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={msg().money.recurrence.dayNames[d]}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: on ? colors.moss : colors.card,
                  borderWidth: 1,
                  borderColor: on ? colors.moss : colors.line,
                }}
              >
                <Text style={{ fontFamily: fonts.title, fontSize: 14, color: on ? colors.card : colors.inkSoft }}>{l}</Text>
              </Press>
            );
          })}
        </View>
      )}

      {rule.freq !== 'none' && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          <Muted style={{ fontSize: 15, color: colors.ink }}>{t('money.recurrence.every')}</Muted>
          <IconButton name="down" size={18} label={t('money.recurrence.less')} onPress={() => set({ interval: Math.max(1, rule.interval - 1) })} />
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: colors.ink, minWidth: 18, textAlign: 'center' }}>{rule.interval}</Text>
          <IconButton name="up" size={18} label={t('money.recurrence.more')} onPress={() => set({ interval: Math.min(30, rule.interval + 1) })} />
          <Muted style={{ fontSize: 15, color: colors.ink, marginRight: 8 }}>{unit(rule.freq, rule.interval)}</Muted>
          <Chip
            small
            label={rule.until ? t('money.recurrence.until', { date: dateLabel(rule.until) }) : t('money.recurrence.noEnd')}
            active={!!rule.until}
            onPress={() =>
              pickDate(rule.until ?? addDaysKey(start, 30), (d) => set({ until: d }), t('money.recurrence.repeatUntil'), {
                minDate: start,
                selected: rule.until ?? null,
                onClear: () => set({ until: null }),
                clearLabel: t('money.recurrence.noEnd'),
                todaySelects: false,
              })
            }
          />
        </View>
      )}

      {rule.freq !== 'none' && <Muted style={{ color: colors.moss }}>{t('money.recurrence.summary', { text: describe({ ...rule, weekdays }, start) })}</Muted>}
    </View>
  );
}
