import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Card } from '@/components/Layout';
import { Press } from '@/components/Press';
import { Label, Muted, Title } from '@/components/Text';
import { t } from '@/i18n';
import { useToday } from '@/lib/dates';
import { Pet } from '@/features/pet/Pet';
import { colors, fonts, motion } from '@/theme/tokens';
import { CatsBadge, openPlantForm, openPlantSheet, waterToday } from './PlantSheet';
import { usePlantStatuses, type PlantStatus } from './status';
import { plantsSummary, whenLabel } from './summary';

/** Una planta: tocarla abre su ficha; si toca regarla, "regué" a mano */
export function PlantRow({ s, today }: { s: PlantStatus; today: string }) {
  const due = s.inDays <= 0;
  return (
    <Press
      onPress={() => openPlantSheet(s.plant.id)}
      accessibilityRole="button"
      accessibilityLabel={due ? t('plants.section.dueA11y', { name: s.plant.name }) : t('plants.section.nextA11y', { name: s.plant.name, when: whenLabel(s.inDays) })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.lineSoft, backgroundColor: colors.paper }}
    >
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.sageWash, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="leaf" size={18} color={colors.moss} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: fonts.title, fontSize: 16, color: colors.ink }} numberOfLines={1}>
          {s.plant.name}
        </Text>
        <CatsBadge cats={s.species?.cats ?? null} />
      </View>
      {due ? (
        <Press
          onPress={() => waterToday(s.plant.id, s.plant.name, today)}
          accessibilityRole="button"
          accessibilityLabel={t('plants.section.wateredA11y', { name: s.plant.name })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, minHeight: 40, borderRadius: 20, backgroundColor: colors.moss }}
        >
          <Icon name="drop" size={16} color={colors.card} />
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.card }}>{t('plants.section.watered')}</Text>
        </Press>
      ) : (
        <Muted>{whenLabel(s.inDays)}</Muted>
      )}
    </Press>
  );
}

/**
 * "plantas" dentro de la agenda (antes su propia tab): ordenadas por cuándo toca regarlas,
 * con "regué" a mano en las de hoy. Arranca siempre cerrada (PLA-01).
 */
export function PlantsSection() {
  const [open, setOpen] = useState(false);
  const today = useToday();
  const list = usePlantStatuses(today);
  const due = list.filter((s) => s.inDays <= 0);
  const later = list.filter((s) => s.inDays > 0);
  const summary = plantsSummary(list.map((s) => s.inDays));
  // las tabs quedan montadas: al salir de la agenda se cierra, así siempre arranca cerrada
  useFocusEffect(useCallback(() => () => setOpen(false), []));
  const toggle = () => setOpen((o) => !o);
  const a11y = { accessibilityRole: 'button' as const, accessibilityState: { expanded: open }, accessibilityLabel: summary ? t('plants.section.titleA11y', { summary }) : t('plants.section.title') };

  return (
    <Card style={{ paddingVertical: 8, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Press onPress={toggle} {...a11y} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Title>{t('plants.section.title')}</Title>
        </Press>
        {/* milo regando: tocarlo es aparte, no abre la sección */}
        <Pet scene="plantas" />
        {/* misma acción que el título: el lector de pantalla la anuncia una sola vez */}
        <Press onPress={toggle} accessible={false} importantForAccessibility="no-hide-descendants" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, minHeight: 44 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.bodySemi, fontSize: 13, color: due.length ? colors.moss : colors.inkSoft }}>
            {summary}
          </Text>
          <Icon name={open ? 'up' : 'down'} size={16} color={colors.inkSoft} />
        </Press>
      </View>

      {open && (
        <Animated.View entering={FadeIn.duration(motion.sheet.duration)} exiting={FadeOut.duration(160)} style={{ gap: 8, paddingBottom: 6 }}>
          {list.length === 0 && <Muted>{t('plants.section.empty')}</Muted>}
          {due.length > 0 && <Label style={{ marginTop: 2 }}>{t('plants.section.dueToday')}</Label>}
          {due.map((s) => (
            <PlantRow key={s.plant.id} s={s} today={today} />
          ))}
          {later.length > 0 && <Label style={{ marginTop: 6 }}>{t('plants.section.upcoming')}</Label>}
          {later.map((s) => (
            <PlantRow key={s.plant.id} s={s} today={today} />
          ))}
          <Button label={t('plants.section.add')} icon="plus" tone="soft" onPress={() => openPlantForm()} />
        </Animated.View>
      )}
    </Card>
  );
}
