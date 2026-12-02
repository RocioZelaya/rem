import { useEffect, useRef } from 'react';
import { Text, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { Press, ScrollPress } from './Press';
import { colors, fonts, PHASE_CHIP_ORDER, phaseColor, phaseInk, PhaseKey, phaseLabel, radius } from '@/theme/tokens';

/** Margen lateral de las pantallas: la fila deslizable llega hasta el borde y arranca alineada con el resto */
const SCREEN_GUTTER = 16;

export function Chip({ label, active, onPress, color = colors.sage, ink = colors.mossDeep, small, inScroll, disabled }: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  color?: string;
  ink?: string;
  small?: boolean;
  /** Vive en una fila con scroll horizontal: el toque se decide en nativo (ver ScrollPress) */
  inScroll?: boolean;
  /** Solo para mostrar (DIS-13): se ve igual pero no responde */
  disabled?: boolean;
}) {
  const Touch = inScroll ? ScrollPress : Press;
  return (
    <Touch
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      style={{
        paddingHorizontal: small ? 11 : 14,
        paddingVertical: small ? 4 : 6,
        minHeight: small ? 28 : 34,
        justifyContent: 'center',
        borderRadius: radius.chip,
        backgroundColor: active ? color : colors.card,
        borderWidth: 1,
        borderColor: active ? color : colors.line,
      }}
    >
      <Text style={{ fontFamily: active ? fonts.title : fonts.titleSemi, fontSize: small ? 13 : 14, color: active ? ink : colors.inkSoft }}>
        {label}
      </Text>
    </Touch>
  );
}

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  color?: string;
  ink?: string;
}

/**
 * Fila de chips de selección única o múltiple. Se usa en todos los selectores de la app.
 * Con `scroll` (los chips que cambian de vista en una pantalla, DIS-11) es una sola línea deslizable
 * que llega hasta el borde de la pantalla; con `center`, centrada mientras entre entera.
 * Con `readOnly` (DIS-13) muestra solo lo elegido, sin responder.
 */
export function ChipRow<T extends string>({ options, value, onChange, small, scroll, center, readOnly }: {
  options: ChipOption<T>[];
  value: T | T[] | null;
  onChange: (v: T) => void;
  small?: boolean;
  scroll?: boolean;
  center?: boolean;
  readOnly?: boolean;
}) {
  const isActive = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  const follow = useFollowActive(scroll && !readOnly && !Array.isArray(value) ? value : null);
  const shown = readOnly ? options.filter((o) => isActive(o.value)) : options;
  const chips = shown.map((o) => {
    const chip = (
      <Chip
        key={o.value}
        label={o.label}
        small={small}
        active={isActive(o.value)}
        color={o.color}
        ink={o.ink}
        inScroll={scroll && !readOnly}
        disabled={readOnly}
        onPress={() => onChange(o.value)}
      />
    );
    return scroll && !readOnly ? (
      <View key={o.value} onLayout={(e) => follow.onChip(o.value, e.nativeEvent.layout)}>
        {chip}
      </View>
    ) : (
      chip
    );
  });
  if (scroll && !readOnly) {
    return (
      <ScrollView
        ref={follow.ref}
        onLayout={(e) => (follow.box.width = e.nativeEvent.layout.width)}
        onScroll={(e) => (follow.box.x = e.nativeEvent.contentOffset.x)}
        scrollEventThrottle={64}
        onScrollEndDrag={(e) => (follow.box.x = e.nativeEvent.contentOffset.x)}
        onMomentumScrollEnd={(e) => (follow.box.x = e.nativeEvent.contentOffset.x)}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        // sin achicarse: en brainrot el contenido de abajo ocupa todo el alto (flex: 1) y aplastaba la fila
        style={{ marginHorizontal: -SCREEN_GUTTER, flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={{ gap: small ? 6 : 8, paddingHorizontal: SCREEN_GUTTER, flexGrow: 1, justifyContent: center ? 'center' : 'flex-start' }}
      >
        {chips}
      </ScrollView>
    );
  }
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: center ? 'center' : 'flex-start' }}>{chips}</View>;
}

/**
 * Si el chip elegido cambia sin tocarlo (deslizando la pantalla, NAV-07) y quedó fuera de la fila visible,
 * la fila se corre lo justo para mostrarlo. Tocar un chip visible no mueve nada.
 */
function useFollowActive(value: string | null) {
  const ref = useRef<ScrollView>(null);
  const box = useRef({ x: 0, width: 0 }).current;
  const spots = useRef(new Map<string, { x: number; width: number }>()).current;
  useEffect(() => {
    const spot = value === null ? undefined : spots.get(value);
    if (!spot || !box.width) return;
    const left = spot.x - SCREEN_GUTTER;
    const right = spot.x + spot.width + SCREEN_GUTTER - box.width;
    if (left < box.x) ref.current?.scrollTo({ x: Math.max(0, left), animated: true });
    else if (right > box.x) ref.current?.scrollTo({ x: right, animated: true });
  }, [value, box, spots]);
  return { ref, box, onChip: (v: string, l: { x: number; width: number }) => spots.set(v, { x: l.x, width: l.width }) };
}

const PHASE_OPTIONS: ChipOption<PhaseKey>[] = PHASE_CHIP_ORDER.map((p) => ({
  value: p,
  label: phaseLabel[p],
  color: phaseColor[p],
  ink: phaseInk[p],
}));

/** Chips de fases en el orden pedido; con `allowNone` agrega "ninguna" */
export function PhaseChips({ value, onChange, allowNone, center, scroll, readOnly }: {
  value: PhaseKey | null;
  onChange: (p: PhaseKey | null) => void;
  allowNone?: boolean;
  center?: boolean;
  scroll?: boolean;
  readOnly?: boolean;
}) {
  const options: ChipOption<PhaseKey | 'none'>[] = allowNone
    ? [{ value: 'none', label: 'ninguna', color: colors.paperDeep, ink: colors.ink }, ...PHASE_OPTIONS]
    : PHASE_OPTIONS;
  return (
    <ChipRow
      options={options}
      value={value ?? 'none'}
      center={center}
      scroll={scroll}
      readOnly={readOnly}
      onChange={(v) => onChange(v === 'none' ? null : (v as PhaseKey))}
    />
  );
}
