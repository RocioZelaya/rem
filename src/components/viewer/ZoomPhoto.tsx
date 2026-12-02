import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { colors, motion, radius } from '@/theme/tokens';
import { fitContain, panLimit } from './geometry';

const MAX_ZOOM = 5;
const DOUBLE_TAP_ZOOM = 2.5;

export interface ZoomPhotoProps {
  uri: string;
  /** la caja donde va la foto, entera y centrada */
  width: number;
  height: number;
  /** proporción conocida de antemano (ancho / alto); si no, se toma al cargar */
  ratio?: number | null;
  /** otras direcciones de la misma foto, por si la primera no carga (p. ej. otro tamaño) */
  fallbacks?: string[];
  onZoomChange?: (zoomed: boolean) => void;
  /** si está, el doble toque hace esto (p. ej. me gusta en el visor de reels) en vez de agrandar */
  onDoubleTap?: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
}

/**
 * Una foto entera (sin recorte) sobre el papel, con bordes redondeados y zoom (DIS-14):
 * pellizcar, doble toque y arrastrar cuando está agrandada. Sin zoom, arrastrar de costado pasa a la siguiente.
 */
export function ZoomPhoto({ uri: first, width, height, ratio: known, fallbacks, onZoomChange, onDoubleTap, onLongPress, accessibilityLabel }: ZoomPhotoProps) {
  const sources = useMemo(() => [first, ...(fallbacks ?? []).filter((u) => u !== first)], [first, fallbacks]);
  const [attempt, setAttempt] = useState(0);
  const uri = sources[Math.min(attempt, sources.length - 1)];
  const [loaded, setLoaded] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const fit = fitContain(width, height, loaded ?? known);
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);

  const gesture = useMemo(() => {
    const report = (z: boolean) => {
      setZoomed(z);
      onZoomChange?.(z);
    };
    const fw = fit.width;
    const fh = fit.height;
    const clampXY = (s: number) => {
      'worklet';
      const mx = panLimit(fw, width, s);
      const my = panLimit(fh, height, s);
      x.value = Math.min(mx, Math.max(-mx, x.value));
      y.value = Math.min(my, Math.max(-my, y.value));
    };
    const reset = () => {
      'worklet';
      scale.value = withTiming(1, motion.sheet);
      x.value = withTiming(0, motion.sheet);
      y.value = withTiming(0, motion.sheet);
      savedScale.value = 1;
      savedX.value = 0;
      savedY.value = 0;
      runOnJS(report)(false);
    };
    const pinch = Gesture.Pinch()
      .onUpdate((e) => {
        scale.value = Math.min(MAX_ZOOM, Math.max(1, savedScale.value * e.scale));
        clampXY(scale.value);
      })
      .onEnd(() => {
        if (scale.value < 1.05) return reset();
        savedScale.value = scale.value;
        savedX.value = x.value;
        savedY.value = y.value;
        runOnJS(report)(true);
      });
    // arrastrar solo con zoom: sin zoom, deslizar pasa a la foto siguiente
    const pan = Gesture.Pan()
      .enabled(zoomed)
      .onUpdate((e) => {
        x.value = savedX.value + e.translationX;
        y.value = savedY.value + e.translationY;
        clampXY(scale.value);
      })
      .onEnd(() => {
        savedX.value = x.value;
        savedY.value = y.value;
      });
    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .onEnd(() => {
        if (savedScale.value > 1) return reset();
        if (onDoubleTap) return runOnJS(onDoubleTap)();
        scale.value = withTiming(DOUBLE_TAP_ZOOM, motion.sheet);
        savedScale.value = DOUBLE_TAP_ZOOM;
        runOnJS(report)(true);
      });
    const gestures: Parameters<typeof Gesture.Simultaneous> = [pinch, pan, doubleTap];
    if (onLongPress)
      gestures.push(
        Gesture.LongPress()
          .minDuration(350)
          .onStart(() => {
            if (savedScale.value > 1) return;
            runOnJS(onLongPress)();
          }),
      );
    return Gesture.Simultaneous(...gestures);
  }, [zoomed, width, height, fit.width, fit.height, onZoomChange, onDoubleTap, onLongPress, scale, savedScale, x, y, savedX, savedY]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }} collapsable={false}>
        {/* sin overflow 'hidden' en la vista animada: en Android ese recorte hacía desaparecer la foto (como en TweetCard) */}
        <Animated.View style={[{ width: fit.width, height: fit.height, borderRadius: radius.photo, backgroundColor: colors.paperDeep, alignItems: 'center', justifyContent: 'center' }, style]}>
          {loaded == null && <ActivityIndicator color={colors.moss} style={{ position: 'absolute' }} />}
          <Image
            source={{ uri }}
            contentFit="contain"
            cachePolicy="memory-disk"
            transition={120}
            recyclingKey={uri}
            onError={() => setAttempt((a) => (a + 1 < sources.length ? a + 1 : a))}
            onLoad={(e) => {
              const r = e.source.width / e.source.height;
              if (Number.isFinite(r) && r > 0) setLoaded(r);
            }}
            style={{ width: fit.width, height: fit.height, borderRadius: radius.photo }}
            accessibilityLabel={accessibilityLabel}
          />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
