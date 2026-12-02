import { router } from 'expo-router';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import { useEffect, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { notify } from '@/components/sheets/dialogs';
import { closeSheet, useSheetStore } from '@/components/sheets/store';
import { t } from '@/i18n';
import { addToOutbox } from './files';
import { openOutbox } from './OutboxSheet';
import { fileUri } from './shareUri';

/** Cuando se comparte un libro con rem desde otra app (Android o la extensión de iOS), va a la bandeja "para el Kindle" */
function ShareHandler() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();

  useEffect(() => {
    if (!hasShareIntent) return;
    const files = shareIntent.files ?? [];
    if (files.length) {
      try {
        for (const f of files) addToOutbox({ uri: fileUri(f.path, Platform.OS), name: f.fileName, size: f.size });
        // NAV-05: las sheets que estaban abiertas se cierran antes de ir a lecturas
        useSheetStore.getState().stack.forEach((s) => closeSheet(s.id));
        router.navigate('/kindle');
        openOutbox();
      } catch (e) {
        notify(t('kindle.share.saveFailed'), String(e));
      }
    }
    resetShareIntent();
  }, [hasShareIntent, shareIntent, resetShareIntent]);

  return null;
}

export function ShareProvider({ children }: { children: ReactNode }) {
  return (
    <ShareIntentProvider options={{ resetOnBackground: true }}>
      {children}
      <ShareHandler />
    </ShareIntentProvider>
  );
}
