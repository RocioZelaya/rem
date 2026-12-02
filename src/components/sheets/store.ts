import type { ReactNode } from 'react';
import { create } from 'zustand';

export interface SheetEntry {
  id: number;
  render: () => ReactNode;
  onDismiss?: () => void;
  /** Pedido de cierre desde afuera; el host lo anima y después lo saca de la pila */
  closing: boolean;
}

interface SheetStore {
  stack: SheetEntry[];
  push: (e: SheetEntry) => void;
  requestClose: (id: number) => void;
  remove: (id: number) => void;
}

export const useSheetStore = create<SheetStore>((set) => ({
  stack: [],
  push: (e) => set((s) => ({ stack: [...s.stack, e] })),
  requestClose: (id) => set((s) => ({ stack: s.stack.map((e) => (e.id === id ? { ...e, closing: true } : e)) })),
  remove: (id) => set((s) => ({ stack: s.stack.filter((e) => e.id !== id) })),
}));

let nextId = 1;

/** Una sheet abierta hace menos que esto (y todavía abierta) hace ignorar la siguiente: un toque = una apertura (DIS-12) */
export const REPEAT_OPEN_MS = 400;
let last: { id: number; at: number } | null = null;

/** Abre una sheet con el contenido dado. Devuelve su id para cerrarla con `closeSheet`. */
export function openSheet(render: () => ReactNode, opts: { onDismiss?: () => void } = {}): number {
  const now = Date.now();
  // dos toques seguidos (o un toque repetido mientras la app estaba trabada) abrían dos sheets iguales.
  // Si la anterior ya se está cerrando (elegir una opción que abre otra sheet) no es una repetición.
  if (last && now - last.at < REPEAT_OPEN_MS) {
    const prev = useSheetStore.getState().stack.find((e) => e.id === last!.id);
    if (prev && !prev.closing) {
      opts.onDismiss?.(); // quien espera una respuesta (confirm, choose) la recibe vacía
      return prev.id;
    }
  }
  const id = nextId++;
  last = { id, at: now };
  useSheetStore.getState().push({ id, render, onDismiss: opts.onDismiss, closing: false });
  return id;
}

export const closeSheet = (id: number) => useSheetStore.getState().requestClose(id);
