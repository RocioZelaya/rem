import { Image } from 'expo-image';
import { useRef, useState, type ReactElement } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';
import { useViewerStore, type ViewerItem } from './media';
import { safePush } from '@/lib/nav';

const GAP = 3;

/** Grilla de 3 columnas de posts guardados: tocás uno y se abre a pantalla completa */
export function SavedGrid({
  items,
  loading,
  ready,
  hasMore,
  error,
  empty,
  header,
  onLoad,
  itemLabel = (i) => t('ig.saved.itemBy', { name: i.author ?? t('ig.someone') }),
}: {
  items: ViewerItem[];
  loading: boolean;
  ready: boolean;
  hasMore: boolean;
  error: string | null;
  empty: string;
  header?: ReactElement | null;
  onLoad: (more: boolean) => void;
  itemLabel?: (i: ViewerItem) => string;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = (width - GAP * 2) / 3;

  const open = (i: number) => {
    useViewerStore.setState({ items });
    safePush({ pathname: '/reel', params: { start: String(i) } });
  };

  return (
    <FlatList
      data={items}
      numColumns={3}
      keyExtractor={(i) => i.key}
      // guardados y colecciones crecen de a páginas: menos filas armadas fuera de la pantalla
      windowSize={5}
      columnWrapperStyle={{ gap: GAP }}
      contentContainerStyle={{ gap: GAP, paddingBottom: insets.bottom + 20 }}
      refreshControl={<RefreshControl refreshing={loading && items.length > 0} onRefresh={() => onLoad(false)} colors={[colors.rose]} />}
      onEndReached={() => hasMore && !loading && onLoad(true)}
      onEndReachedThreshold={0.6}
      ListHeaderComponent={
        <>
          {header}
          {error ? <Muted style={{ color: colors.clayInk, padding: 14 }}>{error}</Muted> : null}
        </>
      }
      ListEmptyComponent={
        loading || !ready ? <ActivityIndicator color={colors.rose} style={{ marginTop: 40 }} /> : <Muted style={{ textAlign: 'center', marginTop: 40 }}>{empty}</Muted>
      }
      ListFooterComponent={loading && items.length > 0 ? <ActivityIndicator color={colors.rose} style={{ margin: 16 }} /> : null}
      renderItem={({ item, index }) => (
        <Press onPress={() => open(index)} accessibilityRole="button" accessibilityLabel={itemLabel(item)}>
          <View style={{ width: size, height: size * 1.4, backgroundColor: colors.paperDeep }}>
            {!!(item.thumb ?? item.image) && <Image source={{ uri: (item.thumb ?? item.image)! }} recyclingKey={item.key} contentFit="cover" cachePolicy="memory-disk" style={{ flex: 1 }} />}
            {!!item.video && (
              <View style={{ position: 'absolute', top: 6, right: 6 }}>
                <Icon name="play" size={16} color={colors.card} />
              </View>
            )}
          </View>
        </Press>
      )}
    />
  );
}

/** Lee de a una página sin pisarse, con su ruedita y su error */
export function useGridLoader(load: (more: boolean) => Promise<void>) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const run = async (more = false) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      await load(more);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };
  return { loading, error, run };
}
