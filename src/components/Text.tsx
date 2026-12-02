import { Text, TextProps } from 'react-native';
import { colors, type } from '@/theme/tokens';

type Variant = 'screen' | 'hero' | 'card';

/** Títulos en Quicksand */
export function Title({ variant = 'card', style, ...p }: TextProps & { variant?: Variant }) {
  return <Text accessibilityRole="header" {...p} style={[type[variant], { color: colors.ink }, style]} />;
}

/** Texto corrido en Nunito */
export function Body({ style, ...p }: TextProps) {
  return <Text {...p} style={[type.body, { color: colors.ink }, style]} />;
}

/** Texto secundario */
export function Muted({ style, ...p }: TextProps) {
  return <Text {...p} style={[type.body, { fontSize: 13, lineHeight: 18, color: colors.inkSoft }, style]} />;
}

/** Etiqueta chica en mayúsculas */
export function Label({ style, children, ...p }: TextProps) {
  return (
    <Text {...p} style={[type.label, { color: colors.inkSoft }, style]}>
      {typeof children === 'string' ? children.toUpperCase() : children}
    </Text>
  );
}
