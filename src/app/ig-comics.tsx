import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, LinearTransition, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { Muted, Title } from '@/components/Text';
import { byNewest, flushComicsSeen, hydrateComics, loadComics, markComicSeen, unseenPosts, useComics, type ComicItem } from '@/features/brainrot/ig/comics';
import { openComicPeople } from '@/features/brainrot/ig/comicsSheet';
import { useIg, useIgReady } from '@/features/brainrot/ig/IgBridge';
import type { IgPerson } from '@/features/brainrot/ig/inbox';
import { useViewerStore, type ViewerItem } from '@/features/brainrot/ig/media';
import { safePush } from '@/lib/nav';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';

const PAD = 16;

/** Abre el visor a pantalla completa con estos posts; cada uno que mirás deja de ser nuevo */
function openViewer(person: IgPerson, items: ViewerItem[], start: number) {
  useViewerStore.setState({ items, onView: (item) => markComicSeen(person.id, item) });
  safePush({ pathname: '/reel', params: { start: String(start) } });
}

/** "Ya lo leí": aparece la tilde (sin rebote, DIS-05) y la tarjeta se desvanece; ~420 ms en total */
const TICK_MS = 200;
const FADE_DELAY_MS = 180;
const FADE_MS = 240;
const ease = Easing.out(Easing.quad);

/** Filas de la lista: el encabezado de cada cuenta, sus posts nuevos y, si no hay, la nota */
type Row =
  | { kind: 'head'; key: string; person: IgPerson; busy: boolean }
  | { kind: 'card'; key: string; person: IgPerson; item: ComicItem; list: ComicItem[]; index: number }
  | { kind: 'note'; key: string; person: IgPerson; error: string | undefined; read: boolean; busy: boolean; latest: ComicItem[] };

/**
 * Un post nuevo, grande (para ver el cómic cómodo); si es un carrusel, cuántas imágenes tiene.
 * Mantener apretado lo marca como leído (solo ese) y sale de la lista.
 */
const ComicCard = memo(function ComicCard({ row, width }: { row: Extract<Row, { kind: 'card' }>; width: number }) {
  const { item, person } = row;
  // ni más alto que 4:5 ni más bajo que 1,91:1, como el feed
  const ratio = Math.min(Math.max(item.ratio ?? 0.8, 0.8), 1.91);
  const count = item.slides?.length ?? 0;
  // la portada en ~1080 px (lo leído antes de v3.28 no la tiene: la primera imagen, como en Instagram)
  const cover = item.cover ?? item.slides?.[0]?.image ?? item.image;
  const tick = useSharedValue(0);
  const fade = useSharedValue(1);
  const marking = useRef(false);
  const tickStyle = useAnimatedStyle(() => ({ opacity: tick.value, transform: [{ scale: 0.85 + 0.15 * tick.value }] }));
  const cardStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  const markRead = () => {
    if (marking.current) return;
    marking.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const done = () => markComicSeen(person.id, item, true);
    tick.value = withTiming(1, { duration: TICK_MS, easing: ease });
    fade.value = withDelay(
      FADE_DELAY_MS,
      withTiming(0, { duration: FADE_MS, easing: ease }, (finished) => {
        if (finished) runOnJS(done)();
      }),
    );
  };

  return (
    <Animated.View style={[{ marginBottom: 14 }, cardStyle]}>
      <Press
        onPress={() => openViewer(person, row.list, row.index)}
        onLongPress={markRead}
        accessibilityRole="button"
        accessibilityLabel={count ? t('ig.comics.openCarousel', { n: count }) : t('ig.comics.open')}
        accessibilityHint={t('ig.comics.markReadHint')}
        accessibilityActions={[{ name: 'longpress', label: t('ig.comics.markRead') }]}
        onAccessibilityAction={(e) => e.nativeEvent.actionName === 'longpress' && markRead()}
        style={{ width, height: width / ratio, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.paperDeep }}
      >
        {!!cover && <Image source={{ uri: cover }} recyclingKey={item.key} cachePolicy="memory-disk" contentFit="cover" transition={0} style={{ flex: 1 }} />}
        {count > 1 && (
          <View style={{ position: 'absolute', top: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(62,58,57,0.6)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 }}>
            <Icon name="expand" size={12} color={colors.card} />
            <Text style={{ fontFamily: fonts.bodyBold, fontSize: 12, color: colors.card }}>{count}</Text>
          </View>
        )}
        {!!item.video && !count && (
          <View style={{ position: 'absolute', top: 10, right: 10 }}>
            <Icon name="play" size={18} color={colors.card} />
          </View>
        )}
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(251,247,236,0.55)' }, tickStyle]}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.moss, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={34} color={colors.card} />
          </View>
        </Animated.View>
      </Press>
    </Animated.View>
  );
});

function AccountHead({ person, busy }: { person: IgPerson; busy: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
      {person.avatar ? (
        <Image source={{ uri: person.avatar }} recyclingKey={person.id} cachePolicy="memory-disk" style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.paperDeep }} />
      ) : (
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.blush }} />
      )}
      <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.bodyBold, fontSize: 15, color: colors.ink }}>
        @{person.username}
      </Text>
      {busy && <ActivityIndicator size="small" color={colors.rose} />}
    </View>
  );
}

function AccountNote({ row }: { row: Extract<Row, { kind: 'note' }> }) {
  if (row.error) return <Muted style={{ color: colors.clayInk, marginBottom: 14 }}>{t('ig.comics.loadFailed', { msg: row.error })}</Muted>;
  if (row.busy) return <View style={{ height: 14 }} />;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
      <Muted>{row.read ? t('ig.comics.nothingNew') : t('ig.comics.notRead')}</Muted>
      {row.latest.length > 0 && (
        <Press onPress={() => openViewer(row.person, row.latest, 0)} accessibilityRole="link" hitSlop={8}>
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.roseInk, textDecorationLine: 'underline' }}>{t('ig.comics.seeLatest')}</Text>
        </Press>
      )}
    </View>
  );
}

/** Las filas de la lista; solo cambian cuando cambia lo leído o lo visto */
function useRows(): Row[] {
  const people = useComics((s) => s.people);
  const posts = useComics((s) => s.posts);
  const seen = useComics((s) => s.seen);
  const busy = useComics((s) => s.busy);
  const errors = useComics((s) => s.errors);
  return useMemo(() => {
    const rows: Row[] = [];
    for (const person of people) {
      const list = posts[person.id];
      const fresh = unseenPosts(list, seen[person.id]);
      const isBusy = !!busy[person.id];
      rows.push({ kind: 'head', key: `h:${person.id}`, person, busy: isBusy });
      fresh.forEach((item, index) => rows.push({ kind: 'card', key: `c:${person.id}:${item.key}`, person, item, list: fresh, index }));
      // con un error y posts nuevos guardados, se muestran los guardados (como antes)
      if (!fresh.length) rows.push({ kind: 'note', key: `n:${person.id}`, person, error: errors[person.id], read: !!list, busy: isBusy, latest: byNewest(list ?? []) });
    }
    return rows;
  }, [people, posts, seen, busy, errors]);
}

/**
 * Cómics (IG-20): las cuentas que elegiste y sus posts que no viste en rem, el más nuevo arriba.
 * Tocar uno lo abre a pantalla completa con todas sus imágenes; mantenerlo apretado lo marca como leído.
 * Lista virtualizada (v3.28): con muchas cuentas y fotos grandes, una lista entera trababa la pantalla.
 */
export default function IgComics() {
  const insets = useSafeAreaInsets();
  const ig = useIg();
  const ready = useIgReady();
  const { width } = useWindowDimensions();
  const people = useComics((s) => s.people);
  const rows = useRows();
  const [pulling, setPulling] = useState(false);
  const cardWidth = width - PAD * 2;

  useFocusEffect(
    useCallback(() => {
      // lo que miraste en el visor se escribe ya (se agrupaba mientras deslizabas)
      flushComicsSeen();
      hydrateComics();
      if (ready) loadComics(ig).catch(() => {});
    }, [ig, ready]),
  );

  const choose = () => openComicPeople(() => loadComics(ig, true).catch(() => {}));

  const renderItem = useCallback(
    ({ item: row, index }: { item: Row; index: number }) => {
      if (row.kind === 'card') return <ComicCard row={row} width={cardWidth} />;
      if (row.kind === 'note') return <AccountNote row={row} />;
      return (
        <View style={{ marginTop: index ? 12 : 0 }}>
          <AccountHead person={row.person} busy={row.busy} />
        </View>
      );
    },
    [cardWidth],
  );

  const onRefresh = useCallback(() => {
    setPulling(true);
    loadComics(ig, true)
      .catch(() => {})
      .finally(() => setPulling(false));
  }, [ig]);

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
        <Title style={{ fontSize: 18, flex: 1 }}>{t('ig.comics.title')}</Title>
        <IconButton name="sliders" label={t('ig.comics.choose')} onPress={choose} />
      </View>
      <Animated.FlatList
        data={people.length ? rows : []}
        keyExtractor={(r) => r.key}
        renderItem={renderItem}
        // pocas tarjetas a la vez: cada una es una foto grande
        initialNumToRender={3}
        maxToRenderPerBatch={2}
        windowSize={5}
        removeClippedSubviews
        itemLayoutAnimation={LinearTransition.duration(260)}
        contentContainerStyle={{ padding: PAD, paddingBottom: insets.bottom + 40 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={onRefresh} colors={[colors.rose]} />}
        ListHeaderComponent={!ready ? <Muted style={{ marginBottom: 12 }}>{t('ig.opening')}</Muted> : null}
        ListEmptyComponent={
          people.length === 0 ? (
            <View style={{ gap: 14, marginTop: 20 }}>
              <Muted style={{ textAlign: 'center' }}>{t('ig.comics.empty')}</Muted>
              <Button label={t('ig.comics.choose')} icon="sliders" tone="soft" onPress={choose} />
            </View>
          ) : null
        }
      />
    </View>
  );
}
