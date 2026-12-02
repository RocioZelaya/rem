import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { Button } from '@/components/Button';
import { Card } from '@/components/Layout';
import { Label, Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { daily } from '@/db/daily';
import { useToday } from '@/lib/dates';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { questFor, questStreak, rerollQuest, useQuestVisible } from './quest';

const weather = (w: string) => (w === 'sun' ? t('cycle.quest.sun') : w === 'rain' ? t('cycle.quest.rain') : '');

/** "Quest del día": una idea chiquita para salir de casa. Una vez hecha, festeja un momento y desaparece hasta mañana */
export function QuestCard() {
  // oculta desde "secciones" (QST-05)
  return useQuestVisible() ? <Quest /> : null;
}

function Quest() {
  const today = useToday();
  const { quest, reroll } = useQuery(() => questFor(today), [today]);
  // primitivos: un tilde en otra daily no redibuja la tarjeta (GEN-06)
  const { done, streak } = useQuery(() => {
    const dates = daily.doneDates('quest');
    return { done: dates.has(today), streak: questStreak(today, dates) };
  }, [today]);
  // Al marcarla se muestra "¡hecha!" un ratito (se puede deshacer) y después la tarjeta se va
  const [celebrating, setCelebrating] = useState(false);
  useEffect(() => {
    if (!celebrating) return;
    const timer = setTimeout(() => setCelebrating(false), 1400);
    return () => clearTimeout(timer);
  }, [celebrating]);

  if (done && !celebrating) return null;

  return (
    <Animated.View exiting={FadeOutUp.duration(350)}>
      <Card style={{ gap: 10, paddingVertical: 14 }}>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: -8,
            right: 26,
            width: 58,
            height: 16,
            backgroundColor: colors.sage,
            opacity: 0.7,
            transform: [{ rotate: '4deg' }],
          }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Label style={{ color: colors.moss, flex: 1 }}>{t('cycle.quest.title')}</Label>
          {streak > 0 && <Text style={{ fontFamily: fonts.bodyBold, fontSize: 12, color: colors.roseInk }}>{t('cycle.quest.streak', { n: streak })}</Text>}
        </View>
        <Animated.View key={`${today}-${reroll}`} entering={FadeInDown.duration(220)}>
          <Text style={{ fontFamily: fonts.title, fontSize: 19, lineHeight: 25, color: done ? colors.inkSoft : colors.ink }}>
            {quest.text}
          </Text>
          {!!weather(quest.weather) && <Muted style={{ marginTop: 4 }}>{weather(quest.weather)}</Muted>}
        </Animated.View>
        {done ? (
          <Animated.View entering={FadeIn}>
            <Text
              onPress={() => {
                setCelebrating(false);
                daily.setDone('quest', 'quest', today, false);
              }}
              style={{ fontFamily: fonts.title, fontSize: 15, color: colors.moss }}
              accessibilityRole="button"
              accessibilityHint={t('cycle.quest.undoHint')}
            >
              {t('cycle.quest.done')}
            </Text>
          </Animated.View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              label={t('cycle.quest.did')}
              icon="check"
              style={{ flex: 1 }}
              onPress={() => {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                setCelebrating(true);
                daily.setDone('quest', 'quest', today, true);
              }}
            />
            <Button label={t('cycle.quest.another')} tone="soft" onPress={() => rerollQuest(today)} />
          </View>
        )}
      </Card>
    </Animated.View>
  );
}
