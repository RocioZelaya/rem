import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/Button';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';

/** Arriba del visor (DIS-14): ✕ en tinta, algo opcional en el medio y "2 / 4" a la derecha */
export function ViewerTop({ onClose, at, count, children }: { onClose: () => void; at: number; count: number; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', top: insets.top + 6, left: 8, right: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}
    >
      <IconButton name="close" label={t('common.Close')} color={colors.ink} onPress={onClose} />
      <View style={{ flex: 1 }} pointerEvents="none">
        {children}
      </View>
      {count > 1 && (
        <Text
          accessibilityLabel={t('common.viewer.position', { n: at + 1, total: count })}
          style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.ink, fontVariant: ['tabular-nums'] }}
        >
          {at + 1} / {count}
        </Text>
      )}
    </View>
  );
}
