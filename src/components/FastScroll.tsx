import { useState } from 'react';
import { Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { colors, fonts } from '@/theme/tokens';

/*
 * KIN-11: barra de scroll rápido. Una agarradera musgo al borde derecho que aparece al scrollear y se esconde sola;
 * arrastrarla mueve la lista en proporción y muestra una burbuja con lo que hay a esa altura (la letra, la carpeta…).
 * Sin rebote (DIS-05): todo con withTiming.
 *
 *   const fast = useFastScroll();
 *   <Animated.FlatList onScroll={fast.onScroll} scrollEventThrottle={16} … />
 *   <FastScroll state={fast} onSeek={(y) => ref.current?.scrollToOffset({ offset: y, animated: false })} labelAt={(p) => …} />
 */

const THUMB_H = 48;
/** Ancho que se puede tocar (la agarradera que se ve es más finita) */
const HIT_W = 40;
const HIDE_AFTER = 1200;

export interface FastScrollState {
  y: SharedValue<number>;
  contentH: SharedValue<number>;
  viewH: SharedValue<number>;
  onScroll: ReturnType<typeof useAnimatedScrollHandler>;
}

/** El scroll de la lista, medido en el hilo de UI */
export function useFastScroll(): FastScrollState {
  const y = useSharedValue(0);
  const contentH = useSharedValue(0);
  const viewH = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      y.value = e.contentOffset.y;
      contentH.value = e.contentSize.height;
      viewH.value = e.layoutMeasurement.height;
    },
  });
  return { y, contentH, viewH, onScroll };
}

export function FastScroll({
  state,
  onSeek,
  labelAt,
  top,
  bottom,
  minPages = 2,
  accessibilityLabel,
}: {
  state: FastScrollState;
  /** scrollear la lista a este offset (sin animación) */
  onSeek: (offset: number) => void;
  /** qué dice la burbuja a esta altura de la lista (0 = arriba, 1 = abajo) */
  labelAt: (fraction: number) => string;
  /** margen del recorrido de la agarradera, arriba y abajo de la pantalla */
  top: number;
  bottom: number;
  /** solo aparece si la lista es más larga que esto (en pantallas) */
  minPages?: number;
  accessibilityLabel?: string;
}) {
  const { y, contentH, viewH } = state;
  const trackH = useSharedValue(0);
  const opacity = useSharedValue(0);
  const dragging = useSharedValue(false);
  const dragY = useSharedValue(0);
  const start = useSharedValue(0);
  // mientras está escondida no ataja toques del borde de la lista
  const [active, setActive] = useState(false);
  const [label, setLabel] = useState('');

  const room = () => {
    'worklet';
    return Math.max(1, trackH.value - THUMB_H);
  };
  const fraction = () => {
    'worklet';
    const max = contentH.value - viewH.value;
    return max > 0 ? Math.min(1, Math.max(0, y.value / max)) : 0;
  };
  const hide = () => {
    'worklet';
    opacity.value = withDelay(
      HIDE_AFTER,
      withTiming(0, { duration: 300 }, (done) => {
        if (done) runOnJS(setActive)(false);
      }),
    );
  };

  // aparece al scrollear (si la lista es larga) y se esconde sola
  useAnimatedReaction(
    () => y.value,
    (cur, prev) => {
      if (prev == null || cur === prev || dragging.value) return;
      if (contentH.value <= viewH.value * minPages) return;
      if (opacity.value < 1) {
        runOnJS(setActive)(true);
        opacity.value = withTiming(1, { duration: 150 }, () => hide());
      } else hide();
    },
  );

  const toOffset = (p: number) => {
    'worklet';
    return p * Math.max(0, contentH.value - viewH.value);
  };
  const showLabel = (p: number) => setLabel(labelAt(p));
  const seekJS = (offset: number, p: number) => {
    onSeek(offset);
    showLabel(p);
  };

  const pan = Gesture.Pan()
    .minDistance(0)
    .onBegin(() => {
      dragging.value = true;
      start.value = fraction() * room();
      dragY.value = start.value;
      opacity.value = withTiming(1, { duration: 100 });
      runOnJS(showLabel)(fraction());
    })
    .onUpdate((e) => {
      const at = Math.min(room(), Math.max(0, start.value + e.translationY));
      dragY.value = at;
      const p = at / room();
      runOnJS(seekJS)(toOffset(p), p);
    })
    .onFinalize(() => {
      dragging.value = false;
      hide();
    });

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateY: dragging.value ? dragY.value : fraction() * room() }] }));
  const shown = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const bubble = useAnimatedStyle(() => ({ opacity: withTiming(dragging.value ? 1 : 0, { duration: 120 }) }));

  return (
    <Animated.View
      pointerEvents={active ? 'box-none' : 'none'}
      onLayout={(e) => (trackH.value = e.nativeEvent.layout.height)}
      style={[{ position: 'absolute', right: 0, top, bottom, width: HIT_W + 120 }, shown]}
    >
      <Animated.View pointerEvents="box-none" style={[{ position: 'absolute', right: 0, top: 0, height: THUMB_H, flexDirection: 'row', alignItems: 'center' }, thumb]}>
        {/* la burbuja: a la izquierda de la agarradera, solo mientras se arrastra */}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              minWidth: 56,
              height: 56,
              borderRadius: 28,
              paddingHorizontal: 14,
              marginRight: 6,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.moss,
              elevation: 4,
              shadowColor: colors.shadow,
              shadowOpacity: 0.2,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: 3 },
            },
            bubble,
          ]}
        >
          <Text numberOfLines={1} style={{ fontFamily: fonts.title, fontSize: label.length > 2 ? 15 : 24, color: colors.card, maxWidth: 140 }}>
            {label}
          </Text>
        </Animated.View>
        <GestureDetector gesture={pan}>
          <View
            accessible={false}
            accessibilityLabel={accessibilityLabel}
            style={{ width: HIT_W, height: THUMB_H, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 4 }}
          >
            <View style={{ width: 6, height: THUMB_H - 8, borderRadius: 3, backgroundColor: colors.moss }} />
          </View>
        </GestureDetector>
      </Animated.View>
    </Animated.View>
  );
}
