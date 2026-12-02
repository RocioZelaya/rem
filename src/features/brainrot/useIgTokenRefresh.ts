import { useEffect } from 'react';
import { AppState } from 'react-native';
import { noteErrors } from '@/features/notify/task';
import { freshToken } from './instagram';

/** Dónde corrió (solo para el diagnóstico de sync_errors, no se muestra) */
const WHERE = 'al abrir rem'; // i18n-ok

/** Renueva el token de la API oficial al abrir rem y al volver a ella (INT-04); como mucho una vez por día */
export function useIgTokenRefresh() {
  useEffect(() => {
    const run = () => void noteErrors('igToken', WHERE, freshToken);
    run();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && run());
    return () => sub.remove();
  }, []);
}
