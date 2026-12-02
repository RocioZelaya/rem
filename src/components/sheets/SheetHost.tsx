import {
  BottomSheetBackdrop,
  BottomSheetFooter,
  BottomSheetModal,
  type BottomSheetFooterProps,
  useBottomSheetTimingConfigs,
  type BottomSheetBackdropProps,
} from '@gorhom/bottom-sheet';
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, motion, radius } from '@/theme/tokens';
import { SheetContext, type SheetInternals } from './context';
import { dismissSheet, dropGuard, isLocked, saveOnDismiss, setGuard, type DismissGuard } from './guard';
import { closeSheet, useSheetStore, type SheetEntry } from './store';
import { t } from '@/i18n';
import { SheetUndoToast, useUndoSheets } from '../UndoToast';

export { useInSheet, useSheet } from './context';

// tocar afuera pasa por el guard del borrador en vez de cerrar directo
const backdropFor = (id: number) =>
  function Backdrop(p: BottomSheetBackdropProps) {
    return (
      <BottomSheetBackdrop
        {...p}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.28}
        pressBehavior="none"
        onPress={() => dismissSheet(id)}
      />
    );
  };

/** La pastilla de "deshacer" va en el footer de la sheet de arriba: flotando sobre la sheet,
 *  Android le daba el toque a lo que había debajo (DIS-09) */
function UndoFooter(p: BottomSheetFooterProps) {
  const insets = useSafeAreaInsets();
  return (
    <BottomSheetFooter {...p} bottomInset={insets.bottom + 12}>
      <SheetUndoToast />
    </BottomSheetFooter>
  );
}

/** Si el contenido de una sheet falla, se muestra el error adentro en vez de cerrar la app */
class SheetErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={{ padding: 24, gap: 6 }}>
        <Text style={{ fontFamily: fonts.title, fontSize: 18, color: colors.ink }}>{t('money.sheets.failed')}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.inkSoft }}>{this.state.error.message}</Text>
      </View>
    );
  }
}

function ManagedSheet({ entry, top }: { entry: SheetEntry; top: boolean }) {
  const ref = useRef<BottomSheetModal>(null);
  const presented = useRef(false);
  const remove = useSheetStore((s) => s.remove);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // abrir y cerrar con una curva suave, sin el rebote del resorte por defecto
  const animationConfigs = useBottomSheetTimingConfigs(motion.sheet);
  const Backdrop = useMemo(() => backdropFor(entry.id), [entry.id]);
  // con un borrador que no se puede guardar, deslizar no cierra (se pregunta al tocar afuera o atrás)
  const [locked, setLocked] = useState(false);
  const closing = useRef(false);

  useEffect(() => {
    ref.current?.present();
    presented.current = true;
  }, []);

  useEffect(() => {
    // nunca dismiss() antes del primer present() (bug conocido de la librería)
    if (entry.closing) closing.current = true;
    if (entry.closing && presented.current) ref.current?.dismiss();
  }, [entry.closing]);

  const close = useCallback(() => closeSheet(entry.id), [entry.id]);
  const ctx = useMemo<SheetInternals>(
    () => ({
      close,
      setGuard: (g: DismissGuard) => {
        setGuard(entry.id, g);
        setLocked(isLocked(g));
      },
    }),
    [close, entry.id],
  );

  return (
    <BottomSheetModal
      ref={ref}
      stackBehavior="push"
      enableDynamicSizing
      topInset={insets.top + 8}
      animationConfigs={animationConfigs}
      maxDynamicContentSize={height * 0.92}
      backdropComponent={Backdrop}
      footerComponent={top ? UndoFooter : undefined}
      backgroundStyle={{ backgroundColor: colors.card, borderRadius: radius.sheet }}
      handleIndicatorStyle={{ backgroundColor: colors.line, width: 40 }}
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      // la app es edge-to-edge: Android ya no achica la ventana, así que la sheet sube sola con el teclado
      android_keyboardInputMode="adjustPan"
      enablePanDownToClose={!locked}
      onDismiss={() => {
        // cerrada deslizando (no con close()): lo escrito se guarda solo
        if (!closing.current) saveOnDismiss(entry.id);
        dropGuard(entry.id);
        remove(entry.id);
        entry.onDismiss?.();
      }}
    >
      <SheetContext.Provider value={ctx}>
        <SheetErrorBoundary>{entry.render()}</SheetErrorBoundary>
      </SheetContext.Provider>
    </BottomSheetModal>
  );
}

/** Se monta una vez en el layout raíz, dentro de BottomSheetModalProvider */
export function SheetHost() {
  const stack = useSheetStore((s) => s.stack);
  const open = stack.filter((e) => !e.closing);
  const topId = open.length ? open[open.length - 1].id : null;

  useEffect(() => {
    useUndoSheets.setState({ open: open.length });
  }, [open.length]);

  // Atrás de Android: primero cierra la sheet de arriba (pasando por su borrador); sin sheets abiertas, navega como siempre
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const open = useSheetStore.getState().stack.filter((e) => !e.closing);
      if (!open.length) return false;
      dismissSheet(open[open.length - 1].id);
      return true;
    });
    return () => sub.remove();
  }, []);

  return (
    <>
      {stack.map((e) => (
        <ManagedSheet key={e.id} entry={e} top={e.id === topId} />
      ))}
    </>
  );
}
