import type { ReactNode } from 'react';

/** En el navegador no hay "compartir con rem" */
export function ShareProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
