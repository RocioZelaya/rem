import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { IconButton } from '@/components/Button';
import { Card } from '@/components/Layout';
import { Muted, Title } from '@/components/Text';
import { offerUndo } from '@/components/UndoToast';
import { useQuery } from '@/db';
import { daily, type DailyEntry, type DailyGroup } from '@/db/daily';
import { plants } from '@/db/plants';
import { usePlantStatuses } from '@/features/plants/status';
import { t } from '@/i18n';
import { useToday } from '@/lib/dates';
import { describe } from '@/lib/recurrence';
import { colors, fonts, motion } from '@/theme/tokens';
import { openDailySettings } from './DailySettingsSheet';

/** Un renglón: al tocarlo se tacha y después se borra del papel por hoy */
function Line({ entry, onDone }: { entry: DailyEntry; onDone: (e: DailyEntry) => void }) {
  const strike = useSharedValue(0);
  const erase = useSharedValue(0);
  const [height, setHeight] = useState(0);
  const [busy, setBusy] = useState(false);

  const lineStyle = useAnimatedStyle(() => ({ width: `${strike.value * 100}%` }));
  const rowStyle = useAnimatedStyle(() => ({
    opacity: 1 - erase.value,
    transform: [{ translateX: erase.value * 14 }],
    // el alto solo se fija mientras se borra: si el texto cambia y baja de renglón, la fila crece
    height: height && erase.value > 0 ? height * (1 - erase.value) : undefined,
  }));

  const take = () => {
    if (busy) return;
    setBusy(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    strike.value = withTiming(1, motion.strike);
    erase.value = withDelay(
      motion.strike.duration + 380,
      withTiming(1, motion.erase, (finished) => {
        if (finished) runOnJS(onDone)(entry);
      }),
    );
  };

  return (
    <Animated.View style={[{ overflow: 'hidden' }, rowStyle]}>
      <Pressable
        onPress={take}
        onLayout={(e) => !busy && setHeight(e.nativeEvent.layout.height)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: false }}
        accessibilityLabel={t('money.daily.markDone', { label: entry.label })}
        style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 44, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}
      >
        <View
          style={{
            width: 20,
            height: 20,
            marginTop: 11,
            borderRadius: entry.kind === 'med' ? 10 : 5,
            borderWidth: 1.5,
            borderColor: colors.sage,
          }}
        />
        <View style={{ justifyContent: 'center', flexShrink: 1 }}>
          <Text style={{ fontFamily: fonts.body, fontSize: 16, lineHeight: 22, color: colors.ink, paddingVertical: 10 }}>{entry.label}</Text>
          {/* la línea cruza el primer renglón (los ítems largos bajan de renglón) */}
          <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: -3, top: 10, height: 22, justifyContent: 'center' }, lineStyle]}>
            <View style={{ height: 2.5, borderRadius: 2, backgroundColor: colors.clay, transform: [{ rotate: '-1.5deg' }] }} />
          </Animated.View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

/** Encabezado de una sección de dailies: título, frecuencia y cuántas quedan */
function SectionHeader({ group, first }: { group: DailyGroup; first: boolean }) {
  const pending = group.entries.filter((e) => !e.done).length;
  return (
    <View style={{ marginTop: first ? 4 : 14, paddingTop: first ? 0 : 10, borderTopWidth: first ? 0 : 1, borderTopColor: colors.line, gap: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
        <Text style={{ flex: 1, fontFamily: fonts.title, fontSize: 16, color: colors.ink }} numberOfLines={1}>
          {group.title ?? t('money.daily.pills')}
        </Text>
        <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: pending ? colors.moss : colors.inkFaint }}>
          {pending ? t('money.daily.pending', { pending, total: group.entries.length }) : t('money.daily.done')}
        </Text>
      </View>
      {group.rule && group.start && <Muted style={{ fontSize: 12 }}>{describe(group.rule, group.start)}</Muted>}
    </View>
  );
}

/** Tarjeta "dailies": medicamentos y checklists fijadas que tocan hoy, cada una en su sección */
export function DailyList() {
  const today = useToday();
  const lists = useQuery(() => daily.forDay(today), [today]);
  // plantas que toca regar hoy (o que ya se regaron hoy, para poder verlas tachadas)
  const plantList = usePlantStatuses(today).filter((s) => s.inDays <= 0 || s.plant.last_watered === today);
  const groups: DailyGroup[] = plantList.length
    ? [
        ...lists,
        {
          key: 'plants',
          title: t('money.daily.plants'),
          rule: null,
          start: null,
          entries: plantList.map((s) => ({ kind: 'plant', id: s.plant.id, label: t('money.daily.water', { name: s.plant.name }), done: s.plant.last_watered === today })),
        },
      ]
    : lists;
  const [showDone, setShowDone] = useState(false);
  const all = groups.flatMap((g) => g.entries);
  const done = all.filter((e) => e.done);
  const markDone = (e: DailyEntry) => (e.kind === 'plant' ? plants.water(e.id, today) : daily.setDone(e.kind, e.id, today, true));
  const unmark = (e: DailyEntry) => (e.kind === 'plant' ? plants.unwater(e.id, today) : daily.setDone(e.kind, e.id, today, false));
  // "regué todas": marca de una las plantas pendientes, con un solo deshacer
  const waterAll = (pending: DailyEntry[]) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    offerUndo(t('money.daily.wateredAll', { count: pending.length }), plants.waterAll(pending.map((e) => e.id), today));
  };
  // Una sección con todo tachado desaparece; con "ver" vuelven para poder desmarcar
  const visible = groups.filter((g) => g.entries.length > 0 && (showDone || g.entries.some((e) => !e.done)));

  return (
    <Card style={{ paddingVertical: 12, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Title style={{ flex: 1 }}>{t('money.daily.title')}</Title>
        <IconButton name="gear" label={t('money.daily.settingsA11y')} color={colors.inkSoft} size={20} onPress={openDailySettings} />
      </View>

      {all.length === 0 && (
        <Pressable onPress={openDailySettings} accessibilityRole="button">
          <Muted style={{ paddingVertical: 6 }}>{t('money.daily.empty')}</Muted>
        </Pressable>
      )}

      {visible.map((g, i) => {
        const pending = g.entries.filter((e) => !e.done);
        const doneHere = g.entries.filter((e) => e.done);
        return (
          <View key={g.key}>
            <SectionHeader group={g} first={i === 0} />
            {pending.map((e) => (
              <Line key={`${e.kind}:${e.id}`} entry={e} onDone={markDone} />
            ))}
            {g.key === 'plants' && pending.length >= 2 && (
              <Pressable
                onPress={() => waterAll(pending)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('money.daily.waterAllA11y', { count: pending.length })}
                style={{ alignSelf: 'flex-end', minHeight: 34, justifyContent: 'center' }}
              >
                <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.moss }}>{t('money.daily.waterAllBtn')}</Text>
              </Pressable>
            )}
            {showDone &&
              doneHere.map((e) => (
                <Pressable
                  key={`${e.kind}:${e.id}`}
                  onLongPress={() => unmark(e)}
                  accessibilityHint={t('money.daily.holdUnmark')}
                  style={{ minHeight: 34, justifyContent: 'center' }}
                >
                  <Text
                    style={{
                      fontFamily: fonts.body,
                      fontSize: 15,
                      color: colors.inkSoft,
                      textDecorationLine: 'line-through',
                      textDecorationColor: colors.clay,
                    }}
                  >
                    {e.label}
                  </Text>
                </Pressable>
              ))}
          </View>
        );
      })}

      {all.length > 0 && done.length === all.length && (
        <Text style={{ fontFamily: fonts.title, fontSize: 15, color: colors.moss, paddingVertical: 6 }}>{t('money.daily.allDone')}</Text>
      )}

      {done.length > 0 && (
        <Pressable onPress={() => setShowDone((s) => !s)} hitSlop={8} accessibilityRole="button">
          <Muted style={{ marginTop: 6 }}>
            {t('money.daily.doneCount', { count: done.length })} · {showDone ? t('money.daily.hide') : t('money.daily.show')}
          </Muted>
        </Pressable>
      )}
      {showDone && done.length > 0 && <Muted style={{ fontSize: 12 }}>{t('money.daily.holdHint')}</Muted>}
    </Card>
  );
}
