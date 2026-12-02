import { Pressable, Text, View } from 'react-native';
import { IconButton } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { Body, Muted, Title } from '@/components/Text';
import { useQuery } from '@/db';
import { events } from '@/db/events';
import type { EventOccurrence } from '@/db/types';
import { openMonthPicker } from '@/components/MonthPickerSheet';
import { t } from '@/i18n';
import { addDaysKey, dayKey, fmt, fromKey, weekDays, weekLabel, weekStartKey } from '@/lib/dates';
import { colors, fonts, radius } from '@/theme/tokens';
import { openEventSheet } from './EventSheet';

export function EventLine({ e }: { e: EventOccurrence }) {
  return (
    <Press
      onPress={() => openEventSheet({ id: e.id, occurrence: e.on })}
      accessibilityRole="button"
      accessibilityLabel={[e.title, e.time ?? t('money.calendar.allDay'), e.recurring ? t('money.calendar.repeats') : null].filter(Boolean).join(', ')}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 48,
        paddingHorizontal: 12,
        backgroundColor: colors.card,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.line,
      }}
    >
      <View style={{ width: 4, alignSelf: 'stretch', marginVertical: 10, borderRadius: radius.round, backgroundColor: e.kind === 'cita' ? colors.rose : colors.sage }} />
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13, color: colors.inkSoft, width: 44 }}>{e.time ?? t('money.calendar.dayShort')}</Text>
      <View style={{ flex: 1, paddingVertical: 8 }}>
        <Body style={{ fontFamily: fonts.bodySemi }} numberOfLines={1}>
          {e.title}
        </Body>
        {!!e.notes && <Muted numberOfLines={1}>{e.notes}</Muted>}
      </View>
      {e.recurring && <Icon name="repeat" size={16} color={colors.moss} />}
    </Press>
  );
}

function DayRow({ day, items, today }: { day: string; items: EventOccurrence[]; today: string }) {
  const isToday = day === today;
  return (
    <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}>
      <View style={{ width: 40, alignItems: 'center', paddingTop: 4 }}>
        <Text style={{ fontFamily: fonts.titleSemi, fontSize: 12, color: colors.inkSoft }}>{fmt(day, 'EEEEEE')}</Text>
        <Text style={{ fontFamily: fonts.title, fontSize: 18, color: isToday ? colors.roseInk : colors.ink }}>{fmt(day, 'd')}</Text>
      </View>
      <View style={{ flex: 1, gap: 6, justifyContent: 'center' }}>
        {items.length === 0 ? (
          <Press
            onPress={() => openEventSheet({ date: day })}
            accessibilityRole="button"
            accessibilityLabel={t('money.calendar.addOn', { date: fmt(day, t('money.patterns.dayLong')) })}
            style={{ minHeight: 40, justifyContent: 'center' }}
          >
            <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.inkFaint }}>{t('money.calendar.nothing')}</Text>
          </Press>
        ) : (
          items.map((e) => <EventLine key={`${e.id}-${e.on}`} e={e} />)
        )}
      </View>
    </View>
  );
}

/** Agenda de una semana (lunes a domingo) con flechas para moverse */
export function WeekAgenda({ weekStart, onWeekChange, today }: {
  weekStart: string;
  onWeekChange: (start: string) => void;
  today: string;
}) {
  const days = weekDays(weekStart);
  const list = useQuery(() => events.between(days[0], days[6]), [weekStart]);
  const isThisWeek = weekStart === weekStartKey(today);

  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <Title variant="hero" style={{ fontSize: 22, flex: 1 }}>
          {t('money.calendar.agenda')}
        </Title>
        <IconButton name="back" label={t('money.calendar.prevWeek')} size={20} onPress={() => onWeekChange(addDaysKey(weekStart, -7))} />
        <Pressable
          onPress={() => openMonthPicker(fromKey(weekStart), fromKey(today), (d) => onWeekChange(weekStartKey(dayKey(d))))}
          accessibilityRole="button"
          accessibilityLabel={t('money.calendar.weekA11y', { week: weekLabel(weekStart) })}
        >
          <Title style={{ fontSize: 14 }}>{weekLabel(weekStart)}</Title>
        </Pressable>
        <IconButton name="forward" label={t('money.calendar.nextWeek')} size={20} onPress={() => onWeekChange(addDaysKey(weekStart, 7))} />
      </View>
      {!isThisWeek && (
        <View style={{ alignSelf: 'flex-end' }}>
          <Chip small label={t('money.calendar.thisWeek')} active color={colors.sageWash} ink={colors.mossDeep} onPress={() => onWeekChange(weekStartKey(today))} />
        </View>
      )}
      {days.map((d) => (
        <DayRow key={d} day={d} today={today} items={list.filter((e) => e.on === d)} />
      ))}
    </View>
  );
}
