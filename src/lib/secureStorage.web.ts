/**
 * En web no hay almacén cifrado: se usa localStorage. Alcanza para probar la app en el navegador,
 * pero no es seguro para guardar un token real.
 */
export const secureStorage = {
  get: async (key: string) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: async (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch {}
  },
  remove: async (key: string) => {
    try {
      localStorage.removeItem(key);
    } catch {}
  },
};
