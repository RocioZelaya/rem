import { router, type Href } from 'expo-router';

/** Mientras dura la transición de una pantalla nueva, otro push se ignora (DIS-12) */
export const PUSH_GUARD_MS = 700;
let lastPush = 0;

/**
 * `router.push` que abre una sola pantalla por toque: si la app estaba trabada y el toque se repitió
 * (o fueron dos toques rápidos), el segundo push llega mientras el primero todavía entra y se ignora.
 * Devuelve si navegó.
 */
export function safePush(href: Href): boolean {
  const now = Date.now();
  if (now - lastPush < PUSH_GUARD_MS) return false;
  lastPush = now;
  router.push(href);
  return true;
}
