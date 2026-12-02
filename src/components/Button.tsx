import { StyleProp, Text, View, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, IconName } from './Icon';
import { Press } from './Press';
import { colors, fonts, radius, TAB_BAR_SPACE } from '@/theme/tokens';

type Tone = 'primary' | 'soft' | 'danger';

const TONES: Record<Tone, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.moss, fg: colors.card, border: colors.moss },
  soft: { bg: colors.card, fg: colors.ink, border: colors.line },
  danger: { bg: 'transparent', fg: colors.clayInk, border: colors.clay },
};

export function Button({ label, onPress, tone = 'primary', icon, disabled, style }: {
  label: string;
  onPress: () => void;
  tone?: Tone;
  icon?: IconName;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = TONES[tone];
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          minHeight: 48,
          paddingHorizontal: 20,
          borderRadius: radius.round,
          backgroundColor: t.bg,
          borderWidth: 1.5,
          borderColor: t.border,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {icon && <Icon name={icon} color={t.fg} size={18} />}
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: t.fg }}>{label}</Text>
    </Press>
  );
}

export function IconButton({ name, onPress, label, color = colors.ink, size = 22 }: {
  name: IconName;
  onPress: () => void;
  label: string;
  color?: string;
  size?: number;
}) {
  return (
    <Press
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 }}
    >
      <Icon name={name} color={color} size={size} />
    </Press>
  );
}

/**
 * Botón flotante sobre la tab bar: "+" por defecto. `icon` cambia el dibujo; con `visible` aparece y se va con un
 * fundido (sin tocarse mientras está escondido) y `dot` le pone un puntito (p. ej. filtros puestos, KIN-09).
 */
export function Fab({ onPress, label, icon = 'plus', visible = true, dot }: {
  onPress: () => void;
  label: string;
  icon?: IconName;
  visible?: boolean;
  dot?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const shown = useDerivedValue(() => withTiming(visible ? 1 : 0, { duration: 180 }), [visible]);
  const fade = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ scale: 0.85 + shown.value * 0.15 }] }));
  return (
    <Animated.View
      pointerEvents={visible ? 'box-none' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'} // i18n-ok
      style={[{ position: 'absolute', right: 20, bottom: insets.bottom + TAB_BAR_SPACE - 6 }, fade]}
    >
      <Press
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={{
          width: 58,
          height: 58,
          borderRadius: 29,
          backgroundColor: colors.moss,
          alignItems: 'center',
          justifyContent: 'center',
          elevation: 6,
          shadowColor: colors.shadow,
          shadowOpacity: 0.22,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
        }}
      >
        <Icon name={icon} color={colors.card} size={icon === 'plus' ? 28 : 26} stroke={2.2} />
        {dot && (
          <View
            style={{
              position: 'absolute',
              top: 9,
              right: 9,
              width: 13,
              height: 13,
              borderRadius: 7,
              backgroundColor: colors.blushDeep,
              borderWidth: 2.5,
              borderColor: colors.moss,
            }}
          />
        )}
      </Press>
    </Animated.View>
  );
}
