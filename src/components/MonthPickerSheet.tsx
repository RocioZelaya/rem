import { useState } from 'react';
import { Text, View } from 'react-native';
import { IconButton } from '@/components/Button';
import { Press } from '@/components/Press';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { msg, t } from '@/i18n';
import { colors, fonts, radius } from '@/theme/tokens';

/** Elegir mes y año de una: año con flechas y los 12 meses en grilla */
function MonthPicker({ value, today, onPick, title }: { value: Date; today: Date; onPick: (d: Date) => void; title?: string }) {
  const { close } = useSheet();
  const [year, setYear] = useState(value.getFullYear());
  const pick = (month: number) => {
    onPick(new Date(year, month, 1));
    close();
  };
  return (
    <SheetBody title={title ?? t('money.picker.goTo')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
        <IconButton name="back" label={t('money.picker.prevYear')} onPress={() => setYear((y) => y - 1)} />
        <Text style={{ fontFamily: fonts.title, fontSize: 22, color: colors.ink, minWidth: 70, textAlign: 'center' }}>{year}</Text>
        <IconButton name="forward" label={t('money.picker.nextYear')} onPress={() => setYear((y) => y + 1)} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, justifyContent: 'space-between' }}>
        {msg().money.months.short.map((m, i) => {
          const current = year === value.getFullYear() && i === value.getMonth();
          const isToday = year === today.getFullYear() && i === today.getMonth();
          return (
            <Press
              key={m}
              onPress={() => pick(i)}
              accessibilityRole="button"
              accessibilityLabel={`${m} ${year}`}
              accessibilityState={{ selected: current }}
              style={{
                width: '31%',
                paddingVertical: 14,
                borderRadius: radius.field,
                alignItems: 'center',
                backgroundColor: current ? colors.blush : colors.paper,
                borderWidth: isToday ? 1.5 : 1,
                borderColor: isToday ? colors.moss : colors.line,
              }}
            >
              <Text style={{ fontFamily: current ? fonts.title : fonts.titleSemi, fontSize: 16, color: colors.ink }}>{m}</Text>
            </Press>
          );
        })}
      </View>
    </SheetBody>
  );
}

export const openMonthPicker = (value: Date, today: Date, onPick: (d: Date) => void, title?: string) =>
  openSheet(() => <MonthPicker value={value} today={today} onPick={onPick} title={title} />);
