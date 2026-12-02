import { Pressable, View } from 'react-native';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';

/**
 * Puntitos de un carrusel (DIS-14): verde musgo el que estás mirando. Se tocan y saltan a esa imagen,
 * como en Instagram. Cada uno tiene un área de toque más grande que el puntito.
 */
export function Dots({ count, at, onPick, disabled }: { count: number; at: number; onPick: (i: number) => void; disabled?: boolean }) {
  if (count < 2) return null;
  // con muchas imágenes (hasta 20) los puntitos se achican un poco para entrar en una línea
  const hit = count > 14 ? 16 : 20;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }} pointerEvents={disabled ? 'none' : 'auto'}>
      {Array.from({ length: count }, (_, i) => (
        <Pressable
          key={i}
          onPress={() => onPick(i)}
          hitSlop={{ top: 10, bottom: 10 }}
          accessibilityRole="button"
          accessibilityLabel={t('common.viewer.goTo', { n: i + 1, total: count })}
          accessibilityState={{ selected: i === at }}
          style={{ width: hit, height: 24, alignItems: 'center', justifyContent: 'center' }}
        >
          <View
            style={{
              width: i === at ? 8 : 6,
              height: i === at ? 8 : 6,
              borderRadius: 4,
              backgroundColor: i === at ? colors.moss : colors.sage,
            }}
          />
        </Pressable>
      ))}
    </View>
  );
}
