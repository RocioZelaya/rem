import { useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/Button';
import { ChipOption, ChipRow } from '@/components/Chip';
import { ScreenBg, ScreenHeader } from '@/components/Layout';
import { openBrainrotSettings } from '@/features/brainrot/BrainrotSettingsSheet';
import { IgHome } from '@/features/brainrot/ig/IgHome';
import { XFeed } from '@/features/brainrot/x/XFeed';
import { useSwipeChips } from '@/features/nav/swipe';
import { t } from '@/i18n';
import { colors, phaseColor, phaseInk } from '@/theme/tokens';

type Tab = 'ig' | 'x';
const TABS: ChipOption<Tab>[] = [
  { value: 'ig', label: 'instagram', color: colors.blushDeep, ink: colors.roseInk },
  { value: 'x', label: 'x', color: phaseColor.ovular, ink: phaseInk.ovular },
];

export default function BrainrotScreen() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('ig');
  // deslizar: instagram → x y en el borde, la sección vecina (NAV-07)
  useSwipeChips(TABS, tab, setTab);
  return (
    <ScreenBg>
      <View style={{ flex: 1, paddingHorizontal: 16, gap: 14, paddingBottom: insets.bottom }}>
        <ScreenHeader
          title={t('x.brainrot.title')}
          right={<IconButton name="gear" label={t('x.brainrot.settings')} color={colors.inkSoft} onPress={openBrainrotSettings} />}
        />
        <ChipRow scroll options={TABS} value={tab} onChange={setTab} />
        {tab === 'ig' ? <IgHome /> : <XFeed />}
      </View>
    </ScreenBg>
  );
}
