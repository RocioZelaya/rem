import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/Button';
import { Muted, Title } from '@/components/Text';
import { openCollectionActions } from '@/features/brainrot/ig/CollectionSheets';
import { useIg, useIgReady } from '@/features/brainrot/ig/IgBridge';
import { loadCollection, useCollections } from '@/features/brainrot/ig/media';
import { SavedGrid, useGridLoader } from '@/features/brainrot/ig/SavedGrid';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';

/** Una colección de tus guardados: sus posts, y desde la tuerquita cambiarle el nombre o borrarla */
export default function IgCollection() {
  const insets = useSafeAreaInsets();
  const ig = useIg();
  const ready = useIgReady();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const collection = useCollections((s) => s.list.find((c) => c.id === id));
  const page = useCollections((s) => s.items[id]);
  // el visor sabe de qué colección vienen (para "sacar de esta colección")
  const items = useMemo(() => (page?.items ?? []).map((i) => ({ ...i, collectionId: id })), [page, id]);
  const { loading, error, run } = useGridLoader((more) => loadCollection(ig, id, more));

  // una vez al abrir (no cada vez que la página escondida se recarga)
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
        <View style={{ flex: 1 }}>
          <Title numberOfLines={1} style={{ fontSize: 18 }}>
            {collection?.name ?? name ?? t('ig.collections.fallbackName')}
          </Title>
          {collection && <Muted style={{ fontSize: 12 }}>{t('ig.collections.posts', { count: collection.count })}</Muted>}
        </View>
        {collection && <IconButton name="gear" label={t('ig.collections.editA11y')} onPress={() => openCollectionActions(ig, collection, () => router.back())} />}
      </View>
      <SavedGrid items={items} loading={loading} ready={ready} hasMore={!!page?.next} error={error} empty={t('ig.collections.empty')} onLoad={run} />
    </View>
  );
}
