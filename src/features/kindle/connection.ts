import { getKv, getKvJson, setKv, useQuery } from '@/db';
import { secureStorage } from '@/lib/secureStorage';

/** Datos para entrar al Kindle por el servidor SSH de KOReader (Herramientas › Red › Servidor SSH) */
export interface KindleConnection {
  host: string;
  port: number;
  user: string;
}

const KOREADER_DEFAULTS: KindleConnection = { host: '', port: 2222, user: 'root' };
const KEY = 'kindle_conn';
const PASSWORD_KEY = 'kindle_password';

/** Rutas en un Kindle con KOReader */
export const KINDLE_PATHS = {
  /** la raíz de lo que se ve por USB; el explorador de carpetas no sube más allá */
  base: '/mnt/us',
  documents: '/mnt/us/documents',
  inbox: '/mnt/us/documents/rem',
  /** donde ella ordena sus libros */
  books: '/mnt/us/koreader/Books',
  stats: '/mnt/us/koreader/settings/statistics.sqlite3',
  docsettings: '/mnt/us/koreader/docsettings',
  hashdocsettings: '/mnt/us/koreader/hashdocsettings',
};

/** Carpetas donde se buscan libros (KIN-02) */
export const DEFAULT_ROOTS = [KINDLE_PATHS.documents, KINDLE_PATHS.books];
const ROOTS_KEY = 'kindle_roots';
export const getRoots = (): string[] => {
  const r = getKvJson<string[]>(ROOTS_KEY, []);
  return r.length ? r : DEFAULT_ROOTS;
};
export const saveRoots = (roots: string[]) => {
  const clean = [...new Set(roots.map((r) => r.trim().replace(/\/$/, '')).filter((r) => r.startsWith('/')))];
  setKv(ROOTS_KEY, JSON.stringify(clean));
};
export const useRoots = () => useQuery(getRoots);

/** Carpeta del Kindle a donde se mandan los archivos (KIN-04) */
const INBOX_KEY = 'kindle_inbox';
export const getInbox = () => getKv(INBOX_KEY) || KINDLE_PATHS.inbox;
export const saveInbox = (path: string) => setKv(INBOX_KEY, path.replace(/\/$/, '') || KINDLE_PATHS.inbox);
export const useInbox = () => useQuery(getInbox);

export const getConnection = (): KindleConnection => ({ ...KOREADER_DEFAULTS, ...getKvJson<Partial<KindleConnection>>(KEY, {}) });
export const saveConnection = (c: Partial<KindleConnection>) => setKv(KEY, JSON.stringify({ ...getConnection(), ...c }));
export const useConnection = () => useQuery(getConnection);

/** KOReader acepta "root" por defecto, o sin contraseña si se activa esa opción */
export const getPassword = async () => (await secureStorage.get(PASSWORD_KEY)) ?? 'root';
export const savePassword = (p: string) => secureStorage.set(PASSWORD_KEY, p);
