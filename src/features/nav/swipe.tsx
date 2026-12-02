import * as Haptics from 'expo-haptics';
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS, useSharedValue } from 'react-native-reanimated';
import { useSheetStore } from '@/components/sheets/store';
import { getTabPrefs, nextChip, nextSection } from './tabs';

/**
 * Deslizar a los costados (NAV-07): cambia de chip de vista y, en el borde, de sección.
 *
 * El gesto vive en cada pantalla de las tabs (`screenLayout` del navegador) y corre en el hilo de UI:
 * no toca estado de React mientras el dedo se mueve, así las pantallas no se redibujan (GEN-06).
 * Le gana todo lo que se mueve antes: un scroll horizontal propio (filas de chips, stories, galerías)
 * o vertical arranca a los ~8 dp y cancela este (que pide 25 dp de costado y menos de 15 de alto).
 * Lo que se activa manteniendo apretado (arrastrar notas, el menú de tu círculo) tampoco pelea:
 * si el dedo tarda más de `MAX_HOLD_MS` en recorrer los 25 dp, no es un deslizamiento.
 * Las sheets viven fuera de las tabs; igual, con una abierta no se cambia nada.
 */
const ACTIVE_X = 25;
const FAIL_Y = 15;
const MAX_HOLD_MS = 280;
/** Recorrido o velocidad que cuentan como deslizamiento al soltar */
const MIN_DISTANCE = 70;
const MIN_FLING_DISTANCE = 30;
const MIN_VELOCITY = 600;

interface ChipsEntry {
  values: readonly unknown[];
  value: unknown;
  onChange: (v: never) => void;
  enabled: boolean;
}

/** Chips registrados por cada sección (por nombre de ruta). Un ref: registrar no redibuja nada. */
const chipsByRoute = new Map<string, { current: ChipsEntry }>();
const RouteContext = createContext<string | null>(null);

/**
 * Hace que deslizar en esta pantalla pase primero por sus chips de vista: al llegar al primero o al último,
 * sigue a la sección vecina. Se llama una vez por pantalla de tab, con lo mismo que recibe su `ChipRow`.
 * `enabled` en false (p. ej. con la búsqueda abierta y los chips escondidos) desliza directo de sección.
 */
export function useSwipeChips<T>(options: readonly (T | { value: T })[], value: T, onChange: (v: T) => void, enabled = true) {
  const route = useContext(RouteContext);
  const values = useMemo(() => options.map((o) => (typeof o === 'object' && o !== null && 'value' in o ? o.value : (o as T))), [options]);
  const entry = useRef<ChipsEntry>({ values, value, onChange: onChange as (v: never) => void, enabled });
  entry.current = { values, value, onChange: onChange as (v: never) => void, enabled };
  useEffect(() => {
    if (!route) return;
    chipsByRoute.set(route, entry);
    return () => {
      if (chipsByRoute.get(route) === entry) chipsByRoute.delete(route);
    };
  }, [route]);
}

interface SwipeNav {
  navigate: (name: string) => void;
}

/** Envoltorio de cada pantalla de las tabs: el gesto y el nombre de la ruta para `useSwipeChips` */
export function SwipeSections({ route, navigation, children }: { route: { name: string }; navigation: SwipeNav; children: ReactNode }) {
  const latest = useRef({ route: route.name, navigation });
  latest.current = { route: route.name, navigation };

  const gesture = useMemo(() => {
    const swipe = (dir: 1 | -1) => {
      if (useSheetStore.getState().stack.length) return;
      const { route: name, navigation: nav } = latest.current;
      const chips = chipsByRoute.get(name)?.current;
      if (chips?.enabled) {
        const next = nextChip(chips.values, chips.value, dir);
        if (next !== null) {
          Haptics.selectionAsync();
          chips.onChange(next as never);
          return;
        }
      }
      const target = nextSection(getTabPrefs().visible, name, dir);
      if (!target) return;
      Haptics.selectionAsync();
      nav.navigate(target);
    };
    return { swipe };
  }, []);

  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startAt = useSharedValue(0);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .manualActivation(true)
        .onTouchesDown((e, state) => {
          if (e.numberOfTouches > 1) {
            state.fail();
            return;
          }
          const t = e.changedTouches[0];
          startX.value = t.absoluteX;
          startY.value = t.absoluteY;
          startAt.value = Date.now();
        })
        .onTouchesMove((e, state) => {
          const t = e.allTouches[0];
          if (!t || e.numberOfTouches > 1) {
            state.fail();
            return;
          }
          const dx = Math.abs(t.absoluteX - startX.value);
          const dy = Math.abs(t.absoluteY - startY.value);
          const held = Date.now() - startAt.value > MAX_HOLD_MS;
          if (dy > FAIL_Y || held) state.fail();
          else if (dx > ACTIVE_X) state.activate();
        })
        .onEnd((e, ok) => {
          if (!ok) return;
          const tx = e.translationX;
          if (Math.abs(tx) < Math.abs(e.translationY) * 1.5) return;
          const far = Math.abs(tx) > MIN_DISTANCE;
          const fling = Math.abs(tx) > MIN_FLING_DISTANCE && Math.abs(e.velocityX) > MIN_VELOCITY && Math.sign(e.velocityX) === Math.sign(tx);
          if (far || fling) runOnJS(gesture.swipe)(tx < 0 ? 1 : -1);
        }),
    [gesture, startX, startY, startAt],
  );

  return (
    <RouteContext.Provider value={route.name}>
      <GestureDetector gesture={pan}>
        <View style={{ flex: 1 }} collapsable={false}>
          {children}
        </View>
      </GestureDetector>
    </RouteContext.Provider>
  );
}
