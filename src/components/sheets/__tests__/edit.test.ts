// DIS-13: registros existentes en solo lectura hasta tocar "editar"
import { createElement, type ReactElement } from 'react';
import { confirm } from '../dialogs';
import { editGuard, useEditMode } from '../edit';
import { dismissSheet, saveOnDismiss, setGuard } from '../guard';
import { openSheet, useSheetStore } from '../store';
import { toast } from '../../UndoToast';

// react-test-renderer viene con jest-expo pero sin tipos
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create, act } = require('react-test-renderer') as { create: (el: ReactElement) => { unmount(): void }; act: (fn: () => void) => void };

jest.mock('../dialogs', () => ({ confirm: jest.fn() }));
jest.mock('../../UndoToast', () => ({ toast: jest.fn() }));

type Mode = ReturnType<typeof useEditMode>;

function mount(existing: boolean) {
  const box: { mode?: Mode } = {};
  function Probe() {
    box.mode = useEditMode(existing);
    return null;
  }
  let r: { unmount(): void } | undefined;
  act(() => {
    r = create(createElement(Probe));
  });
  return { box, unmount: () => act(() => r!.unmount()) };
}

beforeEach(() => {
  jest.clearAllMocks();
  useSheetStore.setState({ stack: [] });
});

describe('useEditMode', () => {
  it('un registro nuevo arranca editando', () => {
    const { box, unmount } = mount(false);
    expect(box.mode!.editing).toBe(true);
    expect(box.mode!.readOnly).toBe(false);
    unmount();
  });

  it('uno existente arranca en solo lectura y "editar" lo pasa a edición con foco en el campo principal', () => {
    jest.useFakeTimers();
    const { box, unmount } = mount(true);
    expect(box.mode!.readOnly).toBe(true);
    const focus = jest.fn();
    (box.mode!.focusRef as { current: unknown }).current = { focus };
    act(() => box.mode!.startEditing());
    expect(box.mode!.editing).toBe(true);
    act(() => {
      jest.runAllTimers();
    });
    expect(focus).toHaveBeenCalledTimes(1);
    act(() => box.mode!.stopEditing());
    expect(box.mode!.readOnly).toBe(true);
    unmount();
    jest.useRealTimers();
  });

  it('al reabrir (montar de nuevo) vuelve a solo lectura', () => {
    const first = mount(true);
    act(() => first.box.mode!.startEditing());
    first.unmount();
    const again = mount(true);
    expect(again.box.mode!.readOnly).toBe(true);
    again.unmount();
  });
});

describe('cerrar en solo lectura', () => {
  it('no pregunta ni guarda, aunque el borrador parezca cambiado', async () => {
    const id = openSheet(() => null);
    const save = jest.fn();
    setGuard(id, editGuard(false, { dirty: true, save, saved: 'nota guardada' }));
    await dismissSheet(id);
    expect(save).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(useSheetStore.getState().stack.find((e) => e.id === id)?.closing).toBe(true);
    expect(saveOnDismiss(id)).toBe(false);
  });

  it('editando, el guard es el de siempre (DIS-10)', () => {
    const save = jest.fn();
    const g = { dirty: true, save, saved: 'evento guardado' };
    expect(editGuard(true, g)).toBe(g);
    setGuard(99, editGuard(true, g));
    expect(saveOnDismiss(99)).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
