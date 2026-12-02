import { createContext, useContext } from 'react';
import type { DismissGuard } from './guard';

export interface SheetContextValue {
  close: () => void;
}

/** Lo que el host le pasa al contenido; `setGuard` solo lo usa `useDismissGuard` */
export interface SheetInternals extends SheetContextValue {
  setGuard: (g: DismissGuard) => void;
}

export const SheetContext = createContext<SheetInternals | null>(null);

/** Dentro de una sheet: `close()` la cierra con animación */
export function useSheet(): SheetContextValue {
  const ctx = useContext(SheetContext);
  // i18n-ok: error de programación, no lo ve la usuaria
  if (!ctx) throw new Error('useSheet() solo funciona dentro de una sheet');
  return ctx;
}

/** true si el componente está dentro de una sheet (los inputs usan otro TextInput ahí) */
export const useInSheet = () => useContext(SheetContext) !== null;
