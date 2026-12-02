import { addDays, addMonths, endOfMonth, endOfWeek, isSameMonth, startOfMonth, startOfWeek } from 'date-fns';
import * as Haptics from 'expo-haptics';
import { memo, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { IconButton } from './Button';
import { Chip } from './Chip';
import { openMonthPicker } from './MonthPickerSheet';
import { Title } from './Text';
import { msg, t } from '@/i18n';
import { dayKey, fmt, fromKey } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';

export function monthRange(month: Date) {
  const start = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
  const end = endOfWeek(endOfMonth(month), { weekStartsOn: 1 });
  return { from: dayKey(start), to: dayKey(end), start, end };
}

export interface DayDecoration {
  /** Fondo suave del día (ventana fértil, etc.) */
  tint?: string;
  /** Marcas debajo del número */
  marks?: ReactNode;
  a11y?: string;
}

const DayCell = memo(function DayCell({ date, inMonth, isToday, selected, disabled, deco, onPress, onLongPress }: {
  date: string;
  inMonth: boolean;
  isToday: boolean;
  selected: boolean;
  /** antes de la fecha mínima: se ve apagado y no se puede tocar */
  disabled?: boolean;
  deco?: DayDecoration;
  onPress: (d: string) => void;
  onLongPress?: (d: string) => void;
}) {
  return (
    <Pressable
      onPress={() => onPress(date)}
      disabled={disabled}
      onLongPress={
        onLongPress &&
        (() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onLongPress(date);
        })
      }
      delayLongPress={320}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={[fmt(date, t('money.patterns.dayLong')), deco?.a11y].filter(Boolean).join(', ')}
      style={{ flex: 1, alignItems: 'center', paddingVertical: 2, opacity: disabled ? 0.35 : 1 }}
    >
      <View
        style={{
          width: '100%',
          maxWidth: 42,
          height: 44,
          borderRadius: 13,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: selected ? colors.blushDeep : deco?.tint ?? 'transparent',
          borderWidth: isToday && !selected ? 1.5 : 0,
          borderColor: colors.moss,
        }}
      >
        <Text style={{ fontFamily: isToday ? fonts.bodyBold : fonts.bodySemi, fontSize: 15, color: inMonth ? colors.ink : colors.inkFaint }}>
          {Number(date.slice(8))}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', height: 10, gap: 2 }}>{deco?.marks}</View>
      </View>
    </Pressable>
  );
});

export function MonthGrid({ month, onMonthChange, selected, today, onSelect, onLongPress, decorate, minDate, maxDate, todaySelects = true }: {
  month: Date;
  onMonthChange: (d: Date) => void;
  selected: string | null;
  today: string;
  onSelect: (d: string) => void;
  onLongPress?: (d: string) => void;
  decorate?: (date: string) => DayDecoration | undefined;
  /** días anteriores a este no se pueden elegir */
  minDate?: string;
  /** días posteriores a este no se pueden elegir */
  maxDate?: string;
  /** "hoy" además de ir al mes elige el día (en la agenda); si no, solo navega */
  todaySelects?: boolean;
}) {
  const { start, end } = monthRange(month);
  const days: Date[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  const weeks = Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
  const showingToday = isSameMonth(month, fromKey(today));

  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <IconButton name="back" label={t('money.picker.prevMonth')} onPress={() => onMonthChange(addMonths(month, -1))} />
        <Pressable
          style={{ flex: 1 }}
          onPress={() => openMonthPicker(month, fromKey(today), onMonthChange)}
          accessibilityRole="button"
          accessibilityLabel={t('money.picker.otherMonth', { month: fmt(month, 'MMMM yyyy') })}
        >
          <Title style={{ textAlign: 'center', fontSize: 19 }} numberOfLines={1} adjustsFontSizeToFit>
            {fmt(month, 'MMMM yyyy')} ▾
          </Title>
        </Pressable>
        <IconButton name="forward" label={t('money.picker.nextMonth')} onPress={() => onMonthChange(addMonths(month, 1))} />
        <View style={{ opacity: showingToday ? 0.45 : 1, marginLeft: 2, marginRight: 8 }}>
          <Chip
            small
            label={t('common.today')}
            active
            color={colors.sageWash}
            ink={colors.mossDeep}
            onPress={() => {
              onMonthChange(fromKey(today));
              if (todaySelects && (!minDate || today >= minDate) && (!maxDate || today <= maxDate)) onSelect(today);
            }}
          />
        </View>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {msg().money.picker.weekdays.map((w, i) => (
          <Text key={i} style={{ flex: 1, textAlign: 'center', fontFamily: fonts.titleSemi, fontSize: 12, color: colors.inkSoft }}>
            {w}
          </Text>
        ))}
      </View>
      {/* una fila por semana: con wrap y anchos en % el redondeo dejaba 6 días por fila */}
      {weeks.map((week) => (
        <View key={dayKey(week[0])} style={{ flexDirection: 'row' }}>
          {week.map((d) => {
            const k = dayKey(d);
            return (
              <DayCell
                key={k}
                date={k}
                inMonth={isSameMonth(d, month)}
                isToday={k === today}
                selected={k === selected}
                disabled={(!!minDate && k < minDate) || (!!maxDate && k > maxDate)}
                deco={decorate?.(k)}
                onPress={onSelect}
                onLongPress={onLongPress}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
}
