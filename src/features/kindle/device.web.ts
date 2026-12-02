import { t } from '@/i18n';
import type { RenameOp, RenamePlan } from './names';
import type { ReadingData } from './scan';

/** En el navegador no hay SSH: la conexión con el Kindle es solo para Android */
export class KindleError extends Error {}
/** El Kindle no contesta (o no hay IP): lo editado queda para la próxima sincronización (KIN-07) */
export class KindleOffline extends KindleError {}
/** El libro ya no está en esa ruta (KIN-07) */
export class KindleMissing extends KindleError {}
/** Se renombró pero no se pudieron escribir los metadatos: el libro ya está en `path` y sigue pendiente (KIN-07) */
export class KindleRenamedOnly extends KindleError {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(message);
  }
}

const unavailable = () => Promise.reject(new KindleError(t('kindle.errors.webOnly')));

export const testConnection = (): Promise<number> => unavailable();
export const sendFiles = (_files: { id: string; uri: string; name: string }[], _onSent: (id: string) => void, _dest?: string): Promise<void> => unavailable();
export const listFolders = (_path: string): Promise<string[]> => unavailable();
export const makeFolder = (_path: string): Promise<void> => unavailable();
export const pullReadingData = (): Promise<ReadingData> => unavailable();

export const planKindleRenames = (): Promise<RenamePlan> => unavailable();
export const applyKindleRenames = (_ops: RenameOp[]): Promise<{ renamed: number; failed: number }> => unavailable();

export interface NameEditResult {
  path: string;
  renamed: boolean;
  clash: boolean;
}
export const pushNameEdit = (_edit: { path: string; title: string; author: string | null }): Promise<NameEditResult> => unavailable();

export const deviceAvailable = false;
export const kindleMessage = (e: unknown) => (e instanceof KindleError ? e.message : t('kindle.errors.generic'));
export class KindleChanged extends KindleError {}
export const removeFromKindle = (_target: import('./deletes').DeleteTargets, _expect: { md5: string | null; size: number | null }): Promise<void> =>
  unavailable();

export interface MoveResult {
  moved: { from: string; to: string }[];
  skipped: number;
}
export const moveOnKindle = (_paths: string[], _target: string): Promise<MoveResult> => unavailable();
