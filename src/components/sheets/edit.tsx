import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, type TextInput } from 'react-native';
import { Button } from '../Button';
import type { DismissGuard } from './guard';
import { t } from '@/i18n';

/**
 * DIS-13: un registro que ya existe se abre en solo lectura y pasa a edición con "editar".
 * Uno nuevo arranca editando. Al reabrir la sheet vuelve a solo lectura (el estado vive en la sheet).
 * `focusRef` va en el campo principal: al tocar "editar" recibe el foco (y abre el teclado).
 */
export function useEditMode(existing: boolean) {
  const [editing, setEditing] = useState(!existing);
  const focusRef = useRef<TextInput>(null);
  const wantFocus = useRef(false);
  const startEditing = useCallback(() => {
    wantFocus.current = true;
    setEditing(true);
  }, []);
  const stopEditing = useCallback(() => {
    Keyboard.dismiss();
    setEditing(false);
  }, []);
  useEffect(() => {
    if (!editing || !wantFocus.current) return;
    wantFocus.current = false;
    // un instante para que el campo ya sea editable antes de pedir el foco
    const timer = setTimeout(() => focusRef.current?.focus(), 60);
    return () => clearTimeout(timer);
  }, [editing]);
  return { editing, readOnly: !editing, startEditing, stopEditing, focusRef };
}

/** En solo lectura no hay borrador: cerrar la sheet no pregunta ni guarda (DIS-10 vale solo editando) */
export const editGuard = (editing: boolean, guard: DismissGuard): DismissGuard =>
  editing ? guard : { dirty: false, save: null, saved: guard.saved };

/** Botón ancho "editar" con lápiz, al pie de la sheet en solo lectura (diseño B elegido con preview) */
export function EditButton({ onPress }: { onPress: () => void }) {
  return <Button label={t('common.edit')} icon="pencil" tone="soft" onPress={onPress} style={{ marginTop: 12 }} />;
}
