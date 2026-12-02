import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { AppState, Pressable, Text, View, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useDerivedValue, useSharedValue, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';
import { useSheetStore } from '@/components/sheets/store';
import { getKv, setKv, useQuery } from '@/db';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { petFrame, type PetFrame } from './frame';
import { BOOK, CAN, DIARY, DROPS, HEART, PET, PLANT, SEED, toRects, type Sprite } from './sprites';

/** Qué hace la mascotita en cada pantalla (MAS-02) */
export type PetScene = 'agenda' | 'notas' | 'plantas' | 'fases' | 'lecturas';

const PETS_KEY = 'pet_visible';
export const usePetVisible = () => useQuery(() => getKv(PETS_KEY) !== '0');
export const setPetVisible = (on: boolean) => setKv(PETS_KEY, on ? '1' : '0');

/** dp por pixel (14×10,5 dp en total) */
const PX = 0.875;
/** Escala de los números pensados para 3 dp por pixel */
const K = PX / 3;
const TICK_MS = 500;
const REACT_MS = 1600;
/** Cuánto camina en la agenda (dp) */
const LANE = 64 * K;
/** Los textitos ("ñam", "zzz") no bajan de acá: más chicos no se leen */
const MIN_FONT = 7;

const PetSprite = memo(function PetSprite({ sprite, px = PX }: { sprite: Sprite; px?: number }) {
  const rects = useMemo(() => toRects(sprite), [sprite]);
  const cols = sprite[0].length;
  const rows = sprite.length;
  return (
    <Svg width={cols * px} height={rows * px} viewBox={`0 0 ${cols} ${rows}`}>
      {rects.map((r, i) => (
        // un poquito más grandes que el pixel: si no, quedan líneas finitas entre filas
        <Rect key={i} x={r.x} y={r.y} width={r.w + 0.04} height={1.04} fill={r.color} />
      ))}
    </Svg>
  );
});

const W = PET.idle[0].length * PX;
const H = PET.idle.length * PX;
const BODIES = Object.keys(PET) as PetFrame['body'][];

/**
 * Una capa que se ve solo en los cuadros donde `frame[k]` vale `is` (o supera `over`).
 * Las capas se dibujan una sola vez; el reloj solo cambia su opacidad en el hilo de UI (sin volver a dibujar con React).
 */
function Layer<Key extends keyof PetFrame>({ frame, k, is, over, style, children }: {
  frame: SharedValue<PetFrame>;
  k: Key;
  is?: PetFrame[Key];
  over?: number;
  style?: ViewStyle;
  children: ReactNode;
}) {
  const shown = useAnimatedStyle(() => {
    const v = frame.value[k];
    return { opacity: (over !== undefined ? (v as number) > over : v === is) ? 1 : 0 };
  });
  return (
    <Animated.View pointerEvents="none" style={[style, shown]}>
      {children}
    </Animated.View>
  );
}

/**
 * La mascotita de rem: decoración chiquita que vive en el encabezado de algunas pantallas.
 * Agenda: pasea y tocarla le da de comer · notas: escribe en su diario, tocarla es un mimo ·
 * plantas: riega su plantita · fases: duerme · lecturas: lee.
 * Solo se anima con la pantalla a la vista, rem en primer plano y sin una sheet encima (PEN-07):
 * el reloj es un valor compartido de Reanimated, así cada cuadro no vuelve a dibujar la pantalla con React.
 */
export function Pet({ scene }: { scene: PetScene }) {
  const visible = usePetVisible();
  const tick = useSharedValue(0);
  const reacting = useSharedValue(false);
  const walking = useSharedValue(false);
  const facing = useSharedValue(1);
  const x = useSharedValue(0);
  const hop = useSharedValue(0);
  const heart = useSharedValue(0);
  const reactTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const frame = useDerivedValue(() => petFrame(scene, tick.value, reacting.value, walking.value));

  // el reloj de los cuadros (y el paseo de la agenda) corre solo con la pantalla a la vista
  useFocusEffect(
    useCallback(() => {
      if (!visible) return;
      let clock: ReturnType<typeof setInterval> | undefined;
      let stroll: ReturnType<typeof setTimeout> | undefined;
      const walk = () => {
        stroll = setTimeout(
          () => {
            const to = Math.round(Math.random() * LANE);
            const dist = Math.abs(to - x.value);
            if (dist > 8 * K) {
              facing.value = to > x.value ? 1 : -1;
              walking.value = true;
              x.value = withTiming(to, { duration: (dist * 45) / K, easing: Easing.linear }, () => {
                walking.value = false;
              });
            }
            walk();
          },
          7000 + Math.random() * 6000,
        );
      };
      const stop = () => {
        clearInterval(clock);
        clearTimeout(stroll);
        clock = stroll = undefined;
      };
      const sync = () => {
        const run = AppState.currentState === 'active' && useSheetStore.getState().stack.length === 0;
        if (!run) return stop();
        if (clock) return;
        clock = setInterval(() => (tick.value += 1), TICK_MS);
        if (scene === 'agenda') walk();
      };
      sync();
      const app = AppState.addEventListener('change', sync);
      const sheets = useSheetStore.subscribe(sync);
      return () => {
        stop();
        app.remove();
        sheets();
      };
    }, [visible, scene, tick, x, facing, walking]),
  );
  useEffect(() => () => clearTimeout(reactTimer.current), []);

  const react = () => {
    Haptics.selectionAsync();
    reacting.value = true;
    clearTimeout(reactTimer.current);
    reactTimer.current = setTimeout(() => (reacting.value = false), REACT_MS);
    if (scene === 'notas' || scene === 'lecturas' || scene === 'plantas') {
      heart.value = 0;
      heart.value = withTiming(1, { duration: REACT_MS });
    }
    if (scene === 'plantas' || scene === 'agenda') hop.value = withSequence(withTiming(-6 * K, { duration: 140 }), withTiming(0, { duration: 160 }));
  };

  const petStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: hop.value }] }));
  const faceStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: facing.value }] }));
  const heartStyle = useAnimatedStyle(() => ({ opacity: heart.value === 0 || heart.value === 1 ? 0 : 1 - heart.value, transform: [{ translateY: -heart.value * 16 * K }] }));

  if (!visible) return null;

  const pet = (
    <Pressable onPress={react} accessibilityRole="button" accessibilityLabel={t(`cycle.pet.labels.${scene}`)} hitSlop={16}>
      <Animated.View style={[{ width: W, height: H }, faceStyle]}>
        {BODIES.map((b) => (
          <Layer key={b} frame={frame} k="body" is={b} style={{ position: 'absolute' }}>
            <PetSprite sprite={PET[b]} />
          </Layer>
        ))}
      </Animated.View>
      {scene === 'lecturas' &&
        // el libro, en las manitos; cada tanto (o al tocarla) da vuelta la hoja
        ([0, 1] as const).map((p) => (
          <Layer key={p} frame={frame} k="book" is={p} style={{ position: 'absolute', left: (W - 9 * PX) / 2, top: 6 * PX }}>
            <PetSprite sprite={BOOK[p]} />
          </Layer>
        ))}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: W / 2 - 7 * K, top: -10 * K }, heartStyle]}>
        <PetSprite sprite={HEART} />
      </Animated.View>
      {scene === 'agenda' && (
        <Layer frame={frame} k="seed" is={1} style={{ position: 'absolute', left: W / 2 - PX, top: -2 * PX }}>
          <PetSprite sprite={SEED} />
        </Layer>
      )}
    </Pressable>
  );

  return (
    <View pointerEvents="box-none" style={{ height: H, justifyContent: 'flex-end' }}>
      {scene === 'agenda' ? (
        <View style={{ width: W + LANE, height: H }}>
          <Animated.View style={[{ position: 'absolute', left: 0, bottom: 0 }, petStyle]}>
            {pet}
            {/* ancho propio: si no, hereda el de milo y la "m" cae al renglón de abajo */}
            <Layer frame={frame} k="yum" is={1} style={{ position: 'absolute', top: -MIN_FONT - 4, left: W - 2, width: MIN_FONT * 4 }}>
              <Text numberOfLines={1} style={{ fontFamily: fonts.title, fontSize: MIN_FONT, lineHeight: MIN_FONT + 2, color: colors.roseInk }}>
                {t('cycle.pet.yum')}
              </Text>
            </Layer>
          </Animated.View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
          <Animated.View style={petStyle}>{pet}</Animated.View>
          {scene === 'notas' && (
            <View pointerEvents="none" style={{ marginLeft: 2 * K }}>
              {/* la primera página da el tamaño; la otra va encima */}
              <Layer frame={frame} k="diary" is={0}>
                <PetSprite sprite={DIARY[0]} />
              </Layer>
              <Layer frame={frame} k="diary" is={1} style={{ position: 'absolute' }}>
                <PetSprite sprite={DIARY[1]} />
              </Layer>
            </View>
          )}
          {scene === 'plantas' && (
            <>
              <View pointerEvents="none" style={{ marginLeft: -PX, marginBottom: 5 * PX }}>
                <PetSprite sprite={CAN} />
                {/* el agua cae del pico de la regadera; al tocarla, más rápido */}
                <View style={{ position: 'absolute', right: -PX, top: 6 * PX }}>
                  <Layer frame={frame} k="drops" is={0}>
                    <PetSprite sprite={DROPS[0]} />
                  </Layer>
                  <Layer frame={frame} k="drops" is={1} style={{ position: 'absolute' }}>
                    <PetSprite sprite={DROPS[1]} />
                  </Layer>
                </View>
              </View>
              <View pointerEvents="none" style={{ marginLeft: 2 * PX }}>
                <PetSprite sprite={PLANT} />
              </View>
            </>
          )}
          {scene === 'fases' && (
            // zzz que van apareciendo de a uno (se esconden mientras está despierta)
            <View pointerEvents="none" style={{ width: 16, height: H, marginLeft: 1 }}>
              {[0, 1, 2].map((n) => (
                <Layer key={n} frame={frame} k="zzz" over={n} style={{ position: 'absolute', left: n * 4, top: H - MIN_FONT - 3 - n * 5 }}>
                  <Text style={{ fontFamily: fonts.title, fontSize: MIN_FONT + n, lineHeight: MIN_FONT + 2 + n, color: colors.inkSoft }}>z</Text>
                </Layer>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}
