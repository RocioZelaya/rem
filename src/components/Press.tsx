import { Pressable, PressableProps, StyleProp, ViewStyle } from 'react-native';
import { Pressable as NativePressable, type PressableProps as NativePressableProps } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useRef } from 'react';
import { throttleTap } from '@/lib/tap';
import { motion } from '@/theme/tokens';


const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** El rebote de los presionables: se achica un poquito al apoyar el dedo */
function usePop() {
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return {
    style,
    down: () => (scale.value = withSpring(0.96, motion.springPop)),
    up: () => (scale.value = withSpring(1, motion.springSoft)),
  };
}

/**
 * Presionable con rebote. El estilo y la animación viven en el MISMO elemento,
 * así un botón posicionado en absoluto (como el FAB) recibe los toques.
 * No pasar `transform` en `style`: lo pisa la animación de escala.
 */
export function Press({ style, onPress, onPressIn, onPressOut, ...p }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
  const pop = usePop();
  const last = useRef({ at: 0 }).current;
  return (
    <AnimatedPressable
      {...p}
      onPress={throttleTap(onPress, last)}
      onPressIn={(e) => {
        pop.down();
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        pop.up();
        onPressOut?.(e);
      }}
      style={[style, pop.style]}
    />
  );
}

/**
 * El mismo rebote para lo que vive dentro de una fila con scroll horizontal (DIS-11).
 * El `Pressable` de React Native decide si el dedo sigue "adentro" con `measure()`, que en la nueva
 * arquitectura sale del árbol de sombras (con la posición de scroll que tenga guardada) y no de la vista real:
 * si esa posición quedó vieja, el toque se cancelaba ("no pasa nada") o caía corrido. Este usa el de
 * gesture-handler, que decide en nativo con las medidas reales de la vista.
 */
export function ScrollPress({ style, onPress, onPressIn, onPressOut, ...p }: Omit<NativePressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
  const pop = usePop();
  const last = useRef({ at: 0 }).current;
  return (
    <Animated.View style={pop.style}>
      <NativePressable
        {...p}
        onPress={throttleTap(onPress, last)}
        android_disableSound
        android_ripple={{ color: 'transparent' }}
        onPressIn={(e) => {
          pop.down();
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          pop.up();
          onPressOut?.(e);
        }}
        style={style}
      />
    </Animated.View>
  );
}
