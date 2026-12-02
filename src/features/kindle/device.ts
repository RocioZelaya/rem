import SSHClient from '@dylankenneally/react-native-ssh-sftp';
import { Directory, File, Paths } from 'expo-file-system';
import { t } from '@/i18n';
import { getConnection, getInbox, getPassword, getRoots, KINDLE_PATHS } from './connection';
import { customMetadata, parseLuaTable, readSidecar, type SidecarInfo } from './koreader';
import { clearSendCopies, withRenamedCopy } from './files';
import { deleteTargets, safeChild, type DeleteTargets } from './deletes';
import type { AmazonEntry } from './amazon';
import {
  dirOf,
  parseFileName,
  planMoves,
  planRenames,
  plainPath as plain,
  safeFolder,
  sdrOf,
  type FolderEntry,
  type NameMeta,
  type RenameOp,
  type RenamePlan,
} from './names';
import { interleaveSdrs, isBookFile, LIMITS, prettyFolder, scanKindle, sdrCandidates, type Ls, type ReadingData } from './scan';
import { readAmazonFiles, readStatsFile } from './statsFile';
import { withTimeout } from './timeout';

/**
 * Conexión SFTP con el Kindle (servidor SSH de KOReader).
 * La librería trabaja con rutas locales sin "file://" (`plain`).
 */

export class KindleError extends Error {}
/** El Kindle no contesta (o no hay IP): lo editado queda para la próxima sincronización (KIN-07) */
export class KindleOffline extends KindleError {}
/** El libro ya no está en esa ruta (KIN-07) */
export class KindleMissing extends KindleError {}
/** KIN-08: en esa ruta hay otro archivo (otro tamaño u otro md5), o no se pudo confirmar que sea el mismo: no se borra */
export class KindleChanged extends KindleError {}
/** Se renombró pero no se pudieron escribir los metadatos: el libro ya está en `path` y sigue pendiente (KIN-07) */
export class KindleRenamedOnly extends KindleError {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(message);
  }
}

/** Si el Kindle no contesta (apagado, otra Wi-Fi), la librería tardaba más de un minuto en rendirse */
const CONNECT_MS = 8000;

async function withClient<T>(fn: (c: SSHClient) => Promise<T>): Promise<T> {
  const { host, port, user } = getConnection();
  if (!host) throw new KindleOffline(t('kindle.errors.noHost'));
  const unreachable = () => new KindleOffline(t('kindle.errors.unreachable', { host, port }));
  let client: SSHClient;
  try {
    // si la conexión llega después del tope, se cierra (nadie la va a usar)
    client = await withTimeout(SSHClient.connectWithPassword(host, port, user, await getPassword()), CONNECT_MS, unreachable, (late) => late.disconnect());
  } catch (e) {
    if (e instanceof KindleError) throw e;
    throw /auth/i.test(rawMessage(e)) ? new KindleError(t('kindle.errors.badPassword')) : unreachable();
  }
  try {
    const noSftp = () => new KindleError(t('kindle.errors.noSftp'));
    await withTimeout(client.connectSFTP(), CONNECT_MS, noSftp).catch((e) => {
      throw e instanceof KindleError ? e : noSftp();
    });
    return await fn(client);
  } catch (e) {
    // los errores de la librería vienen en inglés: nunca se muestran crudos
    throw e instanceof KindleError ? e : new KindleError(t('kindle.errors.talkFailed'));
  } finally {
    client.disconnect();
  }
}

const rawMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Una operación sobre una ruta del Kindle: si falla, dice cuál */
const at = <T>(path: string, verb: 'read' | 'write', p: Promise<T>): Promise<T> =>
  p.catch(() => {
    throw new KindleError(t(verb === 'read' ? 'kindle.errors.cantRead' : 'kindle.errors.cantWrite', { folder: prettyFolder(path) }));
  });

/** El mensaje para mostrar de cualquier error del Kindle */
export const kindleMessage = (e: unknown) => (e instanceof KindleError ? e.message : t('kindle.errors.generic'));

/** Prueba la conexión y cuenta los archivos de la carpeta de documentos */
export const testConnection = () => withClient(async (c) => (await at(KINDLE_PATHS.documents, 'read', c.sftpLs(KINDLE_PATHS.documents))).length);

const lsOf = (c: SSHClient): Ls => (path) => c.sftpLs(path);

/** Crea la carpeta (y las de arriba que falten) */
async function mkdirs(c: SSHClient, path: string) {
  const parts = path.split('/').filter(Boolean);
  for (let i = 1; i <= parts.length; i++) {
    const p = `/${parts.slice(0, i).join('/')}`;
    if (p.length <= KINDLE_PATHS.base.length) continue;
    try {
      await c.sftpMkdir(p);
    } catch {
      // ya existe
    }
  }
}

/**
 * Manda archivos a la carpeta elegida (por defecto documents/rem); KOReader los ve al refrescar.
 * Cada uno sube con su nombre real desde una copia que se borra apenas se subió (antes quedaban en la caché para siempre).
 */
export async function sendFiles(files: { id: string; uri: string; name: string }[], onSent: (id: string) => void, dest = getInbox()) {
  clearSendCopies();
  await withClient(async (c) => {
    await mkdirs(c, dest);
    for (const f of files) {
      await withRenamedCopy(f.uri, f.name, (copy) => at(dest, 'write', c.sftpUpload(plain(copy), dest)));
      onSent(f.id);
    }
  });
}

/** Subcarpetas de una carpeta del Kindle, para el explorador (sin ocultas ni .sdr) */
export const listFolders = (path: string) =>
  withClient(async (c) => {
    const entries = await at(path, 'read', c.sftpLs(path));
    return entries
      .filter((e) => e.isDirectory)
      .map((e) => e.filename.replace(/\/$/, ''))
      .filter((n) => n && !n.startsWith('.') && !n.endsWith('.sdr'))
      .sort((a, b) => a.localeCompare(b));
  });

export const makeFolder = (path: string) => withClient((c) => mkdirs(c, path));

const MAX_SIDECARS = 400;

/**
 * Lee el metadata.*.lua de una carpeta .sdr: undefined si no tiene (el libro nunca se abrió),
 * null si está pero no se pudo leer.
 */
async function readSdr(c: SSHClient, sdr: string, dir: Directory, n: number): Promise<SidecarInfo | null | undefined> {
  const files = await c.sftpLs(sdr).catch(() => []);
  const meta = files.find((f) => /^metadata\..+\.lua$/.test(f.filename));
  if (!meta) return undefined;
  const sub = new Directory(dir, String(n));
  sub.create();
  try {
    const local = await c.sftpDownload(`${sdr}/${meta.filename}`, plain(sub.uri));
    return readSidecar(await new File(`file://${local}`).text());
  } catch {
    return null;
  }
}

/** Cuántos `.sdr` se miran como mucho (cada uno es un pedido al Kindle); los de Amazon no tienen metadata pero igual se miran */
const MAX_SDR_LOOKS = LIMITS.sdrs;

/** KIN-02: bases del lector de Amazon */
const AMAZON_DB = '/var/local/cc.db';
const FMCACHE_DB = '/mnt/us/system/fmcache/fmcache.db';

/** Baja un archivo a su propia carpeta de la caché; null si no está o no se pudo */
async function download(c: SSHClient, remote: string, dir: Directory, sub: string): Promise<string | null> {
  const d = new Directory(dir, sub);
  d.create({ intermediates: true, idempotent: true });
  try {
    return `file://${await c.sftpDownload(remote, plain(d.uri))}`;
  } catch {
    return null;
  }
}

/**
 * KIN-02: lo leído en el lector de Amazon (cc.db, con su -wal si está, y fmcache.db). Nunca frena la sincronización:
 * si algo no está o no se puede leer, [] (el Kindle puede no tener el lector de Amazon, o un firmware distinto).
 */
async function pullAmazon(c: SSHClient, dir: Directory): Promise<AmazonEntry[]> {
  try {
    const cc = await download(c, AMAZON_DB, dir, 'amazon');
    if (!cc) return [];
    const wal = await download(c, `${AMAZON_DB}-wal`, dir, 'amazon');
    const fm = await download(c, FMCACHE_DB, dir, 'fmcache');
    return await readAmazonFiles({ uri: cc, wal }, fm);
  } catch {
    return [];
  }
}

/** Baja las estadísticas y los sidecars de KOReader, lo leído en el lector de Amazon y lista los libros de las carpetas */
export async function pullReadingData(): Promise<ReadingData> {
  const dir = new Directory(Paths.cache, 'koreader');
  if (dir.exists) dir.delete();
  dir.create();
  return withClient(async (c) => {
    const statsPath = await at(KINDLE_PATHS.stats, 'read', c.sftpDownload(KINDLE_PATHS.stats, plain(dir.uri)));
    const summaries = await readStatsFile(`file://${statsPath}`);

    // los .sdr de docsettings / hashdocsettings primero y con su propio tope, para que una biblioteca grande no los deje afuera
    const meta = await scanKindle(lsOf(c), [KINDLE_PATHS.docsettings, KINDLE_PATHS.hashdocsettings]);
    const scan = await scanKindle(lsOf(c), getRoots());
    // alternados: con 400+ en docsettings igual se miran los .sdr junto a los libros (si no, esos quedaban en "sin leer")
    const order = interleaveSdrs(meta.sdrs, scan.sdrs, Infinity);
    // KIN-07: de qué libro es cada .sdr (al lado del libro o espejado en docsettings), para guardar su ruta
    const bookOf = new Map<string, string>();
    for (const f of scan.files) for (const s of sdrCandidates(f.path, KINDLE_PATHS.docsettings)) bookOf.set(s, f.path);
    const sidecars: SidecarInfo[] = [];
    const openedSdrs: string[] = [];
    let looked = 0;
    let cut = false;
    for (const sdr of order) {
      // el tope cuenta solo los que tienen metadata de KOReader: los .sdr del lector de Amazon (.yjr, .mbp) no gastan lugar
      if (openedSdrs.length >= MAX_SIDECARS || looked >= MAX_SDR_LOOKS) {
        cut = true;
        break;
      }
      looked++;
      const side = await readSdr(c, sdr, dir, openedSdrs.length + 1);
      if (side === undefined) continue;
      openedSdrs.push(sdr);
      // un sidecar ilegible (null) no frena la sincronización
      // (en hashdocsettings no hay ruta: queda el doc_path de KOReader, si el libro sigue ahí)
      if (side) sidecars.push({ ...side, file: bookOf.get(sdr) ?? (side.file && scan.files.some((f) => f.path === side.file) ? side.file : null) });
    }
    const amazon = await pullAmazon(c, dir);
    return { summaries, sidecars, files: scan.files, openedSdrs, amazon, truncated: meta.truncated || scan.truncated || cut };
  });
}

/** Libros cuyos metadatos (título y autor del sidecar) sirven para el nombre: en un PDF suelen ser basura ("Microsoft Word - doc1") */
const META_NAMES = /\.(epub|mobi|azw3?|kfx|fb2)(\.zip)?$/i;

/**
 * KIN-06: qué libros del Kindle cambiarían de nombre ("Título - Autor.epub"), con sus .sdr y su carpeta en docsettings.
 * Título y autor salen del sidecar si el libro se abrió alguna vez; si no, del nombre del archivo.
 */
export async function planKindleRenames(): Promise<RenamePlan> {
  const dir = new Directory(Paths.cache, 'koreader-names');
  if (dir.exists) dir.delete();
  dir.create();
  return withClient(async (c) => {
    const meta = await scanKindle(lsOf(c), [KINDLE_PATHS.docsettings]);
    const scan = await scanKindle(lsOf(c), getRoots());
    // con un escaneo incompleto podría faltar el .sdr de un libro: renombrarlo lo separaría de su progreso
    if (meta.truncated || scan.truncated || meta.failed || scan.failed) throw new Error(t('kindle.rename.incomplete'));
    const sdrs = new Set([...meta.sdrs, ...scan.sdrs]);
    const props = new Map<string, { title: string | null; author: string | null }>();
    let n = 0;
    for (const f of scan.files) {
      if (n >= MAX_SIDECARS || !META_NAMES.test(f.name)) continue;
      const sdr = sdrCandidates(f.path, KINDLE_PATHS.docsettings).find((s) => sdrs.has(s));
      if (!sdr) continue;
      const side = await readSdr(c, sdr, dir, ++n);
      if (side) props.set(f.path, { title: side.title, author: side.authors });
    }
    return planRenames(scan.files, sdrs, KINDLE_PATHS.docsettings, (p) => props.get(p));
  });
}

/**
 * Renombra en el Kindle: primero los .sdr, al final el libro. Si algo falla, deshace lo de ese libro
 * (así nunca queda un libro separado de su progreso) y sigue con el próximo.
 */
export const applyKindleRenames = (ops: RenameOp[]) =>
  withClient(async (c) => {
    let renamed = 0;
    let failed = 0;
    for (const op of ops) {
      if (await renameOne(c, op)) renamed++;
      else failed++;
    }
    return { renamed, failed };
  });

/** Mueve un libro (sus .sdr primero); si algo falla deshace lo de ese libro y devuelve false */
async function renameOne(c: SSHClient, op: RenameOp): Promise<boolean> {
  const done: RenameOp['moves'] = [];
  try {
    // si desde la vista previa apareció un .sdr que el plan no mueve (abrió el libro), ese libro no se toca
    const planned = new Set(op.moves.map((m) => m.from));
    const sdr = sdrOf(op.path);
    const here = await c.sftpLs(dirOf(op.path));
    if (here.some((e) => `${dirOf(op.path)}/${e.filename.replace(/\/$/, '')}` === sdr) && !planned.has(sdr)) throw new Error('sdr nuevo'); // i18n-ok (interno: cuenta como fallido)
    for (const m of op.moves) {
      await c.sftpRename(m.from, m.to);
      done.push(m);
    }
    return true;
  } catch {
    for (const m of done.reverse()) await c.sftpRename(m.to, m.from).catch(() => undefined);
    return false;
  }
}

const entryName = (e: { filename: string }) => e.filename.replace(/\/$/, '');

/** Baja un archivo del Kindle y devuelve su texto (null si no se pudo) */
async function readRemote(c: SSHClient, remote: string, dir: Directory, n: number): Promise<string | null> {
  const sub = new Directory(dir, String(n));
  sub.create({ intermediates: true });
  try {
    const local = await c.sftpDownload(remote, plain(sub.uri));
    return await new File(`file://${local}`).text();
  } catch {
    return null;
  }
}

export interface NameEditResult {
  /** la ruta del libro después (la nueva si se renombró) */
  path: string;
  renamed: boolean;
  /** no se renombró porque ya hay otro archivo con ese nombre (o comparte su .sdr): solo se escribieron los metadatos */
  clash: boolean;
}

/**
 * KIN-07: manda al Kindle el título y autor editados de un libro: lo renombra a "Título - Autor.ext" (con su .sdr y su
 * carpeta en docsettings, con los mismos chequeos que "limpiar nombres") y escribe `<libro>.sdr/custom_metadata.lua`
 * como lo hace KOReader al editar la información del libro.
 */
export const pushNameEdit = (edit: { path: string; title: string; author: string | null }) =>
  withClient(async (c): Promise<NameEditResult> => {
    const ds = KINDLE_PATHS.docsettings;
    const folder = dirOf(edit.path);
    const here = await at(folder, 'read', c.sftpLs(folder));
    const files = here
      .filter((e) => !e.isDirectory && isBookFile(entryName(e)))
      .map((e) => ({ path: `${folder}/${entryName(e)}`, name: entryName(e) }));
    if (!files.some((f) => f.path === edit.path)) throw new KindleMissing(t('kindle.edit.missing'));
    const sdrs = here.filter((e) => e.isDirectory && entryName(e).endsWith('.sdr')).map((e) => `${folder}/${entryName(e)}`);
    // el espejo en docsettings (si no existe la carpeta, no hay)
    const mirror = await c.sftpLs(`${ds}${folder}`).catch(() => []);
    const mirrorSdrs = mirror.filter((e) => e.isDirectory && entryName(e).endsWith('.sdr')).map((e) => `${ds}${folder}/${entryName(e)}`);

    const meta: NameMeta = { title: edit.title, author: edit.author, exact: true };
    const plan = planRenames(files, [...sdrs, ...mirrorSdrs], ds, (p) => (p === edit.path ? meta : undefined), edit.path);
    let path = edit.path;
    let renamed = false;
    const op = plan.ops[0];
    if (op) {
      if (!(await renameOne(c, op))) throw new KindleError(t('kindle.edit.renameFailed'));
      path = op.moves[op.moves.length - 1].to;
      renamed = true;
    }

    try {
      await writeCustomMetadata(c, edit, path, sdrs, mirrorSdrs);
    } catch (e) {
      // ya se movió: quien llama tiene que guardar la ruta nueva aunque los metadatos queden para después
      if (renamed) throw new KindleRenamedOnly(e instanceof Error ? e.message : String(e), path);
      throw e;
    }
    return { path, renamed, clash: !op && plan.skipped.length > 0 };
  });

async function writeCustomMetadata(
  c: SSHClient,
  edit: { path: string; title: string; author: string | null },
  path: string,
  sdrs: string[],
  mirrorSdrs: string[],
) {
    const ds = KINDLE_PATHS.docsettings;
    // custom_metadata.lua va al .sdr que ya tenga (al lado o en docsettings); si nunca se abrió, al lado del libro
    const oldSdr = sdrOf(edit.path);
    const sdr = !sdrs.includes(oldSdr) && mirrorSdrs.includes(`${ds}${oldSdr}`) ? `${ds}${sdrOf(path)}` : sdrOf(path);
    const tmp = new Directory(Paths.cache, 'koreader-edit');
    if (tmp.exists) tmp.delete();
    tmp.create();
    const inSdr = await c.sftpLs(sdr).catch(() => null);
    if (!inSdr) await mkdirs(c, sdr);
    const customFile = inSdr?.find((e) => entryName(e) === CUSTOM_METADATA);
    const metaFile = inSdr?.find((e) => /^metadata\..+\.lua$/.test(entryName(e)));
    const parse = (src: string | null) => {
      try {
        return src ? parseLuaTable(src) : null;
      } catch {
        return null;
      }
    };
    const existing = customFile ? parse(await readRemote(c, `${sdr}/${CUSTOM_METADATA}`, tmp, 1)) : null;
    let docProps = metaFile ? (parse(await readRemote(c, `${sdr}/${entryName(metaFile)}`, tmp, 2))?.doc_props ?? null) : null;
    if (!docProps || typeof docProps !== 'object') {
      // nunca se abrió: los originales salen del nombre del archivo
      const fromFile = parseFileName(edit.path.slice(edit.path.lastIndexOf('/') + 1));
      docProps = fromFile.author ? { title: fromFile.title, authors: fromFile.author } : { title: fromFile.title };
    }
    const out = new Directory(tmp, 'out');
    out.create();
    const local = new File(out, CUSTOM_METADATA);
    local.write(customMetadata(`${sdr}/${CUSTOM_METADATA}`, edit, { existing, docProps }));
    await at(sdr, 'write', c.sftpUpload(plain(local.uri), sdr));
    try {
      tmp.delete();
    } catch {
      // se borra la próxima vez
    }
}

const CUSTOM_METADATA = 'custom_metadata.lua';

export const deviceAvailable = true;

/* ---------- KIN-12: mover libros entre carpetas ---------- */

export interface MoveResult {
  moved: { from: string; to: string }[];
  /** no se movieron: ya estaban ahí, chocaban con otro archivo, compartían su .sdr, no estaban o falló (y se deshizo) */
  skipped: number;
}

/**
 * Mueve libros a otra carpeta (dentro de las carpetas con libros) con su `.sdr` y su carpeta en docsettings, para que
 * KOReader no pierda progreso ni subrayados. Mismos chequeos que "limpiar nombres" (KIN-06): choques sin distinguir
 * mayúsculas, `.sdr` compartido con otro formato, volver a mirar la carpeta antes de mover y deshacer lo de ese libro si falla.
 */
export const moveOnKindle = (paths: string[], target: string) =>
  withClient(async (c): Promise<MoveResult> => {
    const ds = KINDLE_PATHS.docsettings;
    const roots = getRoots();
    if (!safeFolder(target, roots)) throw new KindleError(t('kindleOrg.move.outside'));
    // nunca fuera de las carpetas con libros
    const ok = [...new Set(paths)].filter((p) => deleteTargets(p, roots, ds));
    const listings = new Map<string, FolderEntry[] | null>();
    const list = async (folder: string) => {
      if (!listings.has(folder))
        listings.set(
          folder,
          await c.sftpLs(folder).then(
            (es) => es.map((e) => ({ name: entryName(e), isDirectory: e.isDirectory })),
            () => null,
          ),
        );
      return listings.get(folder) ?? null;
    };
    if (!(await list(target))) throw new KindleError(t('kindle.errors.cantRead', { folder: prettyFolder(target) }));
    await list(`${ds}${target}`);
    for (const p of ok) {
      await list(dirOf(p));
      await list(`${ds}${dirOf(p)}`);
    }
    const plan = planMoves(ok, target, (f) => listings.get(f) ?? null, ds);
    const moved: MoveResult['moved'] = [];
    for (const op of plan.ops) {
      // la carpeta espejo en docsettings puede no existir todavía
      const mirror = op.moves.find((m) => m.to.startsWith(`${ds}/`));
      if (mirror) await mkdirs(c, dirOf(mirror.to));
      // si falla, renameOne deshace lo de ese libro: cuenta como salteado
      if (await renameOne(c, op)) moved.push({ from: op.path, to: op.moves[op.moves.length - 1].to });
    }
    return { moved, skipped: paths.length - moved.length };
  });

/* ---------- KIN-08: borrar libros del Kindle ---------- */

/** Hasta qué profundidad se vacía un `.sdr` (KOReader guarda archivos sueltos adentro; más hondo es raro) */
const SDR_DEPTH = 3;

/** Vacía y borra una carpeta `.sdr`, sin salir nunca de ella */
async function removeSdr(c: SSHClient, dir: string, depth = 0): Promise<void> {
  if (depth === 0 && !dir.endsWith('.sdr')) throw new KindleError(t('kindle.remove.error'));
  if (depth > SDR_DEPTH) throw new KindleError(t('kindle.remove.error'));
  const entries = await c.sftpLs(dir);
  for (const e of entries) {
    const child = safeChild(dir, e.filename);
    if (!child) throw new KindleError(t('kindle.remove.error'));
    if (e.isDirectory) await removeSdr(c, child, depth + 1);
    else await c.sftpRm(child);
  }
  await c.sftpRmdir(dir);
}

/**
 * Borra un libro del Kindle: primero el archivo y después su `.sdr` (al lado y en docsettings), así un error a mitad
 * de camino nunca deja un libro sin su progreso. Si el `.sdr` es compartido con otro formato ("Dune.epub" y "Dune.pdf"),
 * queda. Las rutas vienen ya validadas (`deleteTargets`); KindleMissing si el libro ya no está.
 */
export const removeFromKindle = (target: DeleteTargets, expect: { md5: string | null; size: number | null }) =>
  withClient(async (c) => {
    const folder = dirOf(target.file);
    const name = target.file.slice(folder.length + 1);
    let here: Awaited<ReturnType<SSHClient['sftpLs']>>;
    try {
      here = await c.sftpLs(folder);
    } catch {
      // la carpeta ya no está (la de arriba se lee y no la tiene): el libro tampoco
      const up = await at(dirOf(folder), 'read', c.sftpLs(dirOf(folder)));
      if (!up.some((e) => e.isDirectory && entryName(e) === folder.slice(dirOf(folder).length + 1))) throw new KindleMissing(t('kindle.edit.missing'));
      throw new KindleError(t('kindle.errors.cantRead', { folder: prettyFolder(folder) }));
    }
    const entry = here.find((e) => !e.isDirectory && entryName(e) === name);
    if (!entry) throw new KindleMissing(t('kindle.edit.missing'));
    // el Kindle (FAT) no distingue mayúsculas: "Dune.epub" y "dune.pdf" comparten "Dune.sdr"
    const low = (p: string) => p.normalize('NFC').toLowerCase();
    const sdrName = target.sdr.slice(folder.length + 1);
    const sdrHere = here.find((e) => e.isDirectory && low(entryName(e)) === low(sdrName));
    const sdrPath = sdrHere ? `${folder}/${entryName(sdrHere)}` : null;
    const mirrorHere = await c.sftpLs(target.mirror).then(() => true, () => false);

    // ¿es el mismo libro que se borró en rem? (por USB pudo cambiar o reemplazarse con el mismo nombre)
    const sizeOk = expect.size == null || entry.fileSize == null ? null : entry.fileSize === expect.size;
    if (sizeOk === false) throw new KindleChanged(t('kindle.remove.changedError'));
    if (expect.md5) {
      const tmp = new Directory(Paths.cache, 'koreader-remove');
      if (tmp.exists) tmp.delete();
      tmp.create();
      let md5: string | null = null;
      const sdrs = [...(sdrPath ? [sdrPath] : []), ...(mirrorHere ? [target.mirror] : [])];
      for (const [i, s] of sdrs.entries()) md5 ??= (await readSdr(c, s, tmp, i + 1))?.md5 ?? null;
      if (md5 !== expect.md5) throw new KindleChanged(t('kindle.remove.changedError'));
    } else if (sizeOk !== true) throw new KindleChanged(t('kindle.remove.changedError'));

    const shared = here.some(
      (e) => !e.isDirectory && entryName(e) !== name && isBookFile(entryName(e)) && low(sdrOf(`${folder}/${entryName(e)}`)) === low(target.sdr),
    );
    await at(target.file, 'write', c.sftpRm(target.file));
    if (shared) return;
    // si el .sdr no se puede borrar, el libro ya no está: queda una carpeta suelta, sin daño
    if (sdrPath) await removeSdr(c, sdrPath).catch(() => undefined);
    if (mirrorHere) await removeSdr(c, target.mirror).catch(() => undefined);
  });
