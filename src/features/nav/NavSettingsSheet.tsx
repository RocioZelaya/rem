import { View } from 'react-native';
import { IconButton } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Toggle } from '@/components/Layout';
import { SheetBody } from '@/components/sheets/SheetBody';
import { openSheet } from '@/components/sheets/store';
import { Body, Muted } from '@/components/Text';
import { setPetVisible, usePetVisible } from '@/features/pet/Pet';
import { setQuestVisible, useQuestVisible } from '@/features/quest/quest';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';
import { saveTabPrefs, tabDef, useTabPrefs } from './tabs';

function NavSettings() {
  const prefs = useTabPrefs();
  const pet = usePetVisible();
  const quest = useQuestVisible();

  const toggle = (name: string, on: boolean) =>
    saveTabPrefs({ ...prefs, visible: on ? [...prefs.visible, name] : prefs.visible.filter((n) => n !== name) });

  const move = (name: string, delta: number) => {
    const order = [...prefs.order];
    const i = order.indexOf(name);
    const j = i + delta;
    // la agenda queda siempre primera
    if (j < 1 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    saveTabPrefs({ ...prefs, order });
  };

  return (
    <SheetBody title={t('money.nav.title')}>
      <Muted>{t('money.nav.hint')}</Muted>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}>
        <Icon name="leaf" color={quest ? colors.ink : colors.inkFaint} />
        <Body style={{ flex: 1, color: quest ? colors.ink : colors.inkSoft }}>{t('cycle.quest.title')}</Body>
        <Toggle label={t('cycle.quest.show')} value={quest} onChange={setQuestVisible} />
      </View>
      <View style={{ gap: 2 }}>
        {prefs.order.map((name, i) => {
          const def = tabDef(name)!;
          const on = prefs.visible.includes(name);
          return (
            <View key={name} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}>
              <Icon name={def.icon} color={on ? colors.ink : colors.inkFaint} />
              <Body style={{ flex: 1, color: on ? colors.ink : colors.inkSoft }}>{def.title}</Body>
              {!def.locked && (
                <>
                  <IconButton name="up" size={18} label={t('money.nav.moveUp', { name: def.title })} color={i > 1 ? colors.inkSoft : colors.line} onPress={() => move(name, -1)} />
                  <IconButton
                    name="down"
                    size={18}
                    label={t('money.nav.moveDown', { name: def.title })}
                    color={i < prefs.order.length - 1 ? colors.inkSoft : colors.line}
                    onPress={() => move(name, 1)}
                  />
                  <Toggle label={t('money.nav.show', { name: def.title })} value={on} onChange={(v) => toggle(name, v)} />
                </>
              )}
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52 }}>
        <Icon name="pet" color={pet ? colors.ink : colors.inkFaint} />
        <Body style={{ flex: 1, color: pet ? colors.ink : colors.inkSoft }}>{t('money.nav.pet')}</Body>
        <Toggle label={t('money.nav.showPet')} value={pet} onChange={setPetVisible} />
      </View>
    </SheetBody>
  );
}

export const openNavSettings = () => openSheet(() => <NavSettings />);
