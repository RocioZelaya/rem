import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/Button';
import { Title } from '@/components/Text';
import { CollectionsRow } from '@/features/brainrot/ig/CollectionSheets';
import { useIg, useIgReady } from '@/features/brainrot/ig/IgBridge';
import { hydrateCollections, hydrateSaved, loadCollections, loadSaved, useSavedStore } from '@/features/brainrot/ig/media';
import { SavedGrid, useGridLoader } from '@/features/brainrot/ig/SavedGrid';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';

/** Tus guardados de Instagram (los mismos de la app): arriba tus colecciones, abajo todo lo guardado */
export default function IgSaved() {
  const insets = useSafeAreaInsets();
  const ig = useIg();
  const ready = useIgReady();
  const items = useSavedStore((s) => s.items);
  const hasMore = useSavedStore((s) => !!s.next);
  const { loading, error, run } = useGridLoader(async (more) => {
    await Promise.all([loadSaved(ig, more), more ? null : loadCollections(ig)]);
  });

  useEffect(() => {
    hydrateSaved();
    hydrateCollections();
  }, []);
  // se lee una vez al abrir, cuando Instagram está listo (la página escondida puede recargarse después y no hay que volver a la página 1)
  const loaded = useRef(false);
  useEffect(() => {
    if (!ready || loaded.current) return;
    loaded.current = true;
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper }}>
      <View
        style={{
          paddingTop: insets.top,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 8,
          paddingBottom: 6,
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
        }}
      >
        <IconButton name="back" label={t('common.Back')} onPress={() => router.back()} />
        <Title style={{ fontSize: 18, flex: 1 }}>{t('ig.saved.title')}</Title>
      </View>
      <SavedGrid
        items={items}
        loading={loading}
        ready={ready}
        hasMore={hasMore}
        error={error}
        empty={t('ig.saved.empty')}
        header={<CollectionsRow ig={ig} />}
        onLoad={run}
      />
    </View>
  );
}
