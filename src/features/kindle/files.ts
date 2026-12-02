import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import { outbox } from '@/db/kindle';
import { copyToContentUri } from '../../../modules/rem-sync';
import { kindleName } from './names';

/** Tipos que KOReader abre bien */
const BOOK_TYPES = [
  'application/epub+zip',
  'application/pdf',
  'application/x-mobipocket-ebook',
  'application/vnd.amazon.ebook',
  'application/x-fictionbook+xml',
  'application/x-cbz',
  'text/plain',
];

const outboxDir = () => {
  const d = new Directory(Paths.document, 'kindle-outbox');
  if (!d.exists) d.create();
  return d;
};

/** Copia un archivo a la carpeta de la app (los temporales del sistema se borran) y lo suma a la bandeja */
export function addToOutbox(f: { uri: string; name: string; size?: number | null }) {
  // KIN-06: "Título - Autor.epub", sin la basura de los sitios de descarga
  const safeName = kindleName(f.name);
  const dest = new File(outboxDir(), `${Date.now()}-${safeName}`);
  new File(f.uri).copy(dest);
  // en el Kindle se ve con ese nombre (sin el prefijo de fecha): se renombra al mandarlo
  outbox.add({ name: safeName, uri: dest.uri, size: f.size ?? dest.size ?? null });
}

/** Elegir libros de Descargas (o cualquier carpeta) */
export async function pickBooks(): Promise<number> {
  const res = await DocumentPicker.getDocumentAsync({ type: [...BOOK_TYPES, '*/*'], multiple: true, copyToCacheDirectory: true });
  if (res.canceled) return 0;
  for (const a of res.assets) addToOutbox({ uri: a.uri, name: a.name, size: a.size });
  return res.assets.length;
}

const sendRoot = () => new Directory(Paths.cache, 'kindle-send');
let sendSeq = 0;

/**
 * Corre `fn` con una copia del archivo con su nombre real (sin el prefijo de fecha de la bandeja), en una carpeta
 * propia de esa copia (dos con el mismo nombre no chocan), y la borra al terminar, salga bien o mal.
 */
export async function withRenamedCopy<T>(uri: string, name: string, fn: (copyUri: string) => Promise<T>): Promise<T> {
  const dir = new Directory(sendRoot(), `${Date.now()}-${++sendSeq}`);
  dir.create({ intermediates: true });
  try {
    const out = new File(dir, kindleName(name));
    new File(uri).copy(out);
    return await fn(out.uri);
  } finally {
    try {
      dir.delete();
    } catch {
      // si no se pudo, la limpia clearSendCopies en el próximo envío
    }
  }
}

/** Borra las copias que hayan quedado de envíos viejos (antes no se borraban nunca) */
export function clearSendCopies() {
  try {
    const d = sendRoot();
    if (d.exists) d.delete();
  } catch {
    // nada que limpiar
  }
}

/**
 * Sin Wi-Fi: copiar a una carpeta elegida con el selector del sistema
 * (por ejemplo la carpeta documents del Kindle conectado por USB).
 */
export async function copyToFolder(files: { id: string; uri: string; name: string }[], onCopied: (id: string) => void): Promise<boolean> {
  const perm = await StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!perm.granted) return false;
  for (const f of files) {
    const mime = f.name.endsWith('.pdf') ? 'application/pdf' : f.name.endsWith('.epub') ? 'application/epub+zip' : 'application/octet-stream';
    const target = await StorageAccessFramework.createFileAsync(perm.directoryUri, kindleName(f.name), mime);
    // copia nativa por stream: antes se leía el libro entero a base64 y un PDF grande dejaba a rem sin memoria.
    // Los dev builds anteriores no la tienen: ahí van los bytes (sin base64, la mitad de memoria)
    if (!(await copyToContentUri(f.uri, target))) new File(target).write(await new File(f.uri).bytes());
    onCopied(f.id);
  }
  return true;
}

/** Elegir a mano un statistics.sqlite3 (copiado del Kindle por USB) */
export async function pickStatsFile(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  return res.canceled ? null : res.assets[0].uri;
}

export function removeOutboxFile(id: string, uri: string) {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // ya no estaba
  }
  outbox.remove(id);
}
