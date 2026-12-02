import { useEffect } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { t } from "@/i18n";
import { colors, fonts, motion, TAB_BAR_SPACE } from "@/theme/tokens";
import { Press } from "./Press";

/** Cuánto queda a la vista el "deshacer" (un aviso sin deshacer dura menos) */
const UNDO_MS = 6000;
const TOAST_MS = 2500;

interface UndoState {
  message: string;
  /** sin undo es un aviso corto ("link copiado") */
  undo?: () => void;
  /** cambia con cada aviso, para reiniciar el tiempo */
  id: number;
}

const useUndo = create<{ current: UndoState | null }>(() => ({
  current: null,
}));

/** Muestra "algo borrado · deshacer" unos segundos; tocar deshacer llama a `undo` */
export function offerUndo(message: string, undo: () => void) {
  useUndo.setState({ current: { message, undo, id: Date.now() } });
}

/** Aviso corto en la misma pastilla, sin deshacer */
export const toast = (message: string) =>
  useUndo.setState({ current: { message, id: Date.now() } });

/** Cuántas sheets abiertas hay (lo mantiene SheetHost); evita importar el store de sheets acá */
export const useUndoSheets = create<{ open: number }>(() => ({ open: 0 }));

/** Pastilla abajo de todo (no es un modal: no tapa ni bloquea la pantalla).
 *  Con una sheet abierta se dibuja adentro de la sheet de arriba: arriba de una sheet, Android
 *  le daba el toque de "deshacer" a lo que había debajo en la sheet. */
export function UndoToast() {
  const insets = useSafeAreaInsets();
  const current = useUndo((s) => s.current);
  const inSheet = useUndoSheets((s) => s.open > 0);

  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(
      () => useUndo.setState({ current: null }),
      current.undo ? UNDO_MS : TOAST_MS,
    );
    return () => clearTimeout(timer);
  }, [current]);

  if (!current || inSheet) return null;
  return <UndoPill current={current} bottom={insets.bottom + TAB_BAR_SPACE - 20} />;
}

/** La misma pastilla, adentro de la sheet de arriba (va en su footer, que monta SheetHost) */
export function SheetUndoToast() {
  const current = useUndo((s) => s.current);
  if (!current) return null;
  return <UndoPill current={current} />;
}

/** Sin `bottom` va en el flujo (footer de la sheet); con `bottom`, flotando sobre la pantalla */
function UndoPill({ current, bottom }: { current: UndoState; bottom?: number }) {
  return (
    <View
      pointerEvents="box-none"
      style={
        bottom === undefined
          ? { alignItems: "center", paddingHorizontal: 16 }
          : { position: "absolute", left: 16, right: 16, bottom, alignItems: "center" }
      }
    >
      <Animated.View
        key={current.id}
        entering={FadeInDown.duration(motion.sheet.duration)}
        exiting={FadeOutDown.duration(180)}
        accessibilityLiveRegion="polite"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          paddingLeft: 18,
          paddingRight: current.undo ? 6 : 18,
          minHeight: 48,
          borderRadius: 24,
          backgroundColor: colors.ink,
          elevation: 6,
        }}
      >
        <Text
          style={{
            fontFamily: fonts.bodySemi,
            fontSize: 14,
            color: colors.card,
          }}
        >
          {current.message}
        </Text>
        {current.undo && (
          <Press
            onPress={() => {
              current.undo?.();
              useUndo.setState({ current: null });
            }}
            accessibilityRole="button"
            accessibilityLabel={t("money.sheets.undoA11y")}
            style={{
              paddingHorizontal: 12,
              minHeight: 40,
              justifyContent: "center",
              borderRadius: 20,
            }}
          >
            <Text
              style={{
                fontFamily: fonts.bodyBold,
                fontSize: 14,
                color: colors.blush,
              }}
            >
              {t("common.undo")}
            </Text>
          </Press>
        )}
      </Animated.View>
    </View>
  );
}
