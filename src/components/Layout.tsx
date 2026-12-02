import type { ReactNode } from 'react';
import { StyleProp, StyleSheet, Switch, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Press } from './Press';
import { Muted, Title } from './Text';
import { colors, radius, space } from '@/theme/tokens';

/** Fondo de pantalla: papel crema con dos manchas suaves, verde y rosa */
export function ScreenBg({ children }: { children: ReactNode }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.paper }}>
      <View pointerEvents="none" style={[styles.blob, { right: -70, top: -50, width: 230, height: 190, backgroundColor: colors.sage, opacity: 0.22 }]} />
      <View pointerEvents="none" style={[styles.blob, { left: -80, top: '62%', width: 210, height: 210, backgroundColor: colors.blush, opacity: 0.38 }]} />
      {children}
    </View>
  );
}

/** Encabezado de pantalla con título y acción opcional */
/** `pet`: la mascotita, al lado del título (ocupa el lugar libre) */
/** `onTitlePress`: el título se puede tocar (se ve igual; se achica apenas al apoyar el dedo) */
export function ScreenHeader({ title, right, aside, pet, onTitlePress, titleA11y }: {
  title: string;
  right?: ReactNode;
  aside?: ReactNode;
  pet?: ReactNode;
  onTitlePress?: () => void;
  /** Qué abre el título al tocarlo, para el lector de pantalla */
  titleA11y?: string;
}) {
  const insets = useSafeAreaInsets();
  const heading = <Title variant="screen">{title}</Title>;
  return (
    <View style={{ paddingTop: insets.top + 12, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.s }}>
      {onTitlePress ? (
        <Press onPress={onTitlePress} accessibilityRole="button" accessibilityLabel={titleA11y ?? title} hitSlop={10}>
          {heading}
        </Press>
      ) : (
        heading
      )}
      {pet && <View style={{ flex: 1, alignItems: 'flex-start', marginBottom: 4 }}>{pet}</View>}
      {aside}
      {right}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** Tarjeta crema translúcida para secciones plegables sobre el papel (cuerpo, recetas) */
export function SoftCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.soft, style]}>{children}</View>;
}

/** Ramita de línea para estados vacíos */
function Sprig({ size = 80 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" opacity={0.5} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d="M50 95 C 50 70, 48 45, 56 10" stroke={colors.moss} strokeWidth={1.8} fill="none" strokeLinecap="round" />
      {[20, 34, 48, 62, 76].map((y, i) => (
        <Path
          key={y}
          d={i % 2 ? `M${52 - (y - 10) * 0.05} ${y} q -18 -4 -24 -16 q 16 0 24 16` : `M${53 - (y - 10) * 0.05} ${y} q 18 -6 24 -18 q -16 2 -24 18`}
          stroke={colors.moss}
          strokeWidth={1.5}
          fill="none"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xl, gap: 4 }}>
      <Sprig />
      <Title style={{ color: colors.inkSoft, fontSize: 17 }}>{title}</Title>
      {hint && <Muted style={{ textAlign: 'center' }}>{hint}</Muted>}
    </View>
  );
}

export function Toggle({ value, onChange, label, disabled }: { value: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <Switch
      value={value}
      disabled={disabled}
      onValueChange={onChange}
      accessibilityLabel={label}
      trackColor={{ true: colors.moss, false: colors.line }}
      thumbColor={colors.card}
    />
  );
}

const styles = StyleSheet.create({
  blob: { position: 'absolute', borderRadius: radius.round },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.l,
  },
  soft: {
    backgroundColor: 'rgba(255,253,246,0.55)',
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
});
