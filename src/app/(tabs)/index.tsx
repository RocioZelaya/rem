import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fab, IconButton } from '@/components/Button';
import { Card, ScreenBg, ScreenHeader } from '@/components/Layout';
import { MonthGrid, monthRange, type DayDecoration } from '@/components/MonthGrid';
import { Label, Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { events } from '@/db/events';
import { WeekAgenda } from '@/features/calendar/Agenda';
import { openDaySheet } from '@/features/calendar/DaySheet';
import { openEventSheet } from '@/features/calendar/EventSheet';
import { CycleMarks } from '@/features/cycle/CycleMarks';
import { seedsLabel } from '@/features/cycle/phases';
import { useCycle } from '@/features/cycle/useCycle';
import { DailyList } from '@/features/daily/DailyList';
import { openPalette } from '@/features/palette/PaletteSheet';
import { openNotifySettings } from '@/features/notify/NotifySettingsSheet';
import { refreshWeather } from '@/features/plants/place';
import { PlantsSection } from '@/features/plants/PlantsSection';
import { QuestCard } from '@/features/quest/QuestCard';
import { t } from '@/i18n';
import { fromKey, weekStartKey } from '@/lib/dates';
import { colors, fonts, phaseLabel, TAB_BAR_SPACE } from '@/theme/tokens';
import { useTabTop } from '@/lib/useTabTop';
import { Pet } from '@/features/pet/Pet';

export default function CalendarScreen() {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  useTabTop(() => scrollRef.current?.scrollTo({ y: 0, animated: true }));
  const { today, prediction, marksFor } = useCycle();
  const [month, setMonth] = useState(() => fromKey(today));
  const [selected, setSelected] = useState(today);
  const [weekStart, setWeekStart] = useState(() => weekStartKey(today));
  const selectDay = useCallback((d: string) => {
    setSelected(d);
    setWeekStart(weekStartKey(d));
  }, []);
  const { from, to } = monthRange(month);
  // el clima ajusta los riegos: se renueva al entrar (como mucho cada 6 h)
  useFocusEffect(useCallback(() => void refreshWeather(), []));

  const monthEvents = useQuery(() => events.between(from, to), [from, to]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of monthEvents) c[e.on] = (c[e.on] ?? 0) + 1;
    return c;
  }, [monthEvents]);
  const marks = useMemo(() => marksFor(from, to), [marksFor, from, to]);

  const decorate = useCallback(
    (d: string): DayDecoration | undefined => {
      const m = marks[d];
      const n = counts[d] ?? 0;
      if (!m && !n) return undefined;
      return {
        tint: m?.fertile ? colors.sageWash : undefined,
        marks: <CycleMarks mark={m} count={n} />,
        a11y: [n ? t('money.home.eventCount', { count: n }) : '', m?.period === 'expected' ? t('money.calendar.periodExpected') : ''].filter(Boolean).join(', '),
      };
    },
    [marks, counts],
  );

  return (
    <ScreenBg>
      <ScrollView ref={scrollRef} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + TAB_BAR_SPACE + 70, gap: 16 }}>
        <ScreenHeader
          title={t('money.home.title')}
          onTitlePress={openPalette}
          titleA11y={t('palette.titleA11y')}
          pet={<Pet scene="agenda" />}
          aside={
            prediction && (
              <View style={{ alignItems: 'flex-end', marginBottom: 6 }}>
                <Label>{t('money.home.cycleDay', { day: prediction.dayOfCycle, phase: phaseLabel[prediction.currentPhase] })}</Label>
                <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.moss }}>{t('money.home.seeds', { seeds: seedsLabel(prediction.currentPhase) })}</Text>
              </View>
            )
          }
          right={<IconButton name="bell" label={t('money.home.notifyA11y')} onPress={openNotifySettings} />}
        />

        <QuestCard />

        <Card style={{ paddingHorizontal: 6, paddingVertical: 8 }}>
          <MonthGrid
            month={month}
            onMonthChange={setMonth}
            selected={selected}
            today={today}
            onSelect={selectDay}
            onLongPress={openDaySheet}
            decorate={decorate}
          />
          <Muted style={{ textAlign: 'center', marginTop: 4, fontSize: 12 }}>{t('money.home.holdHint')}</Muted>
        </Card>

        <DailyList />

        <PlantsSection />

        <WeekAgenda weekStart={weekStart} onWeekChange={setWeekStart} today={today} />
      </ScrollView>
      <Fab label={t('money.home.fab')} onPress={() => openEventSheet({ date: selected })} />
    </ScreenBg>
  );
}
