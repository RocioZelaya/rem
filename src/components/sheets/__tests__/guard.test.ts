import { confirm } from '../dialogs';
import { dismissSheet, dropGuard, saveOnDismiss, setGuard } from '../guard';
import { openSheet, useSheetStore } from '../store';
import { toast } from '../../UndoToast';

jest.mock('../dialogs', () => ({ confirm: jest.fn() }));
jest.mock('../../UndoToast', () => ({ toast: jest.fn() }));

const closing = (id: number) => useSheetStore.getState().stack.find((e) => e.id === id)?.closing;

beforeEach(() => {
  jest.clearAllMocks();
  useSheetStore.setState({ stack: [] });
});

describe('cerrar una sheet con borrador', () => {
  it('sin cambios cierra sin guardar ni preguntar', async () => {
    const id = openSheet(() => null);
    const save = jest.fn();
    setGuard(id, { dirty: false, save, saved: 'nota guardada' });
    await dismissSheet(id);
    expect(save).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(closing(id)).toBe(true);
  });

  it('con cambios guardables guarda solo y avisa', async () => {
    const id = openSheet(() => null);
    const save = jest.fn();
    setGuard(id, { dirty: true, save, saved: 'nota guardada' });
    await dismissSheet(id);
    expect(save).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith('nota guardada');
    expect(closing(id)).toBe(true);
  });

  it('con cambios no guardables pregunta y respeta el "cancelar"', async () => {
    const id = openSheet(() => null);
    setGuard(id, { dirty: true, save: null, saved: 'gasto guardado' });
    (confirm as jest.Mock).mockResolvedValueOnce(false);
    await dismissSheet(id);
    expect(confirm).toHaveBeenCalled();
    expect(closing(id)).toBe(false);

    (confirm as jest.Mock).mockResolvedValueOnce(true);
    await dismissSheet(id);
    expect(closing(id)).toBe(true);
  });

  it('deslizar guarda lo guardable y nada más', () => {
    const save = jest.fn();
    setGuard(7, { dirty: true, save, saved: 'receta guardada' });
    expect(saveOnDismiss(7)).toBe(true);
    expect(toast).toHaveBeenCalledWith('receta guardada');
    setGuard(8, { dirty: true, save: null, saved: 'receta guardada' });
    expect(saveOnDismiss(8)).toBe(false);
    dropGuard(7);
    expect(saveOnDismiss(7)).toBe(false);
  });
});
