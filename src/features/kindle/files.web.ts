import * as DocumentPicker from 'expo-document-picker';
import { outbox } from '@/db/kindle';

/** En el navegador la bandeja guarda la referencia al archivo elegido; enviar al Kindle es solo en Android */
export const BOOK_TYPES = ['application/epub+zip', 'application/pdf', 'text/plain'];

export function addToOutbox(f: { uri: string; name: string; size?: number | null }) {
  outbox.add({ name: f.name, uri: f.uri, size: f.size ?? null });
}

export async function pickBooks(): Promise<number> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true });
  if (res.canceled) return 0;
  for (const a of res.assets) addToOutbox({ uri: a.uri, name: a.name, size: a.size });
  return res.assets.length;
}

export const renamedCopy = (uri: string) => uri;

export async function copyToFolder(): Promise<boolean> {
  return false;
}

export async function pickStatsFile(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*' });
  return res.canceled ? null : res.assets[0].uri;
}

export function removeOutboxFile(id: string) {
  outbox.remove(id);
}
