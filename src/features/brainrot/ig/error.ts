/** Error de un pedido a instagram.com (sin sesión, tardó, respondió mal o sin conexión) */
export class IgError extends Error {
  constructor(
    public code: 'login' | 'timeout' | 'http' | 'offline' | 'rate',
    message?: string,
    public status?: number,
  ) {
    super(message ?? code);
  }
}
