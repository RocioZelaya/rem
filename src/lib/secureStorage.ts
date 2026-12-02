import * as SecureStore from 'expo-secure-store';

/** Guardado de secretos (el token de Instagram). En Android usa el almacén cifrado del sistema. */
export const secureStorage = {
  get: (key: string) => SecureStore.getItemAsync(key),
  set: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  remove: (key: string) => SecureStore.deleteItemAsync(key),
};
