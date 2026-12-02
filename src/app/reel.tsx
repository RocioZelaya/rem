import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, FlatList, Linking, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { fitContain, Gallery, ViewerTop, ZoomPhoto } from '@/components/viewer';
import { notify } from '@/components/sheets/dialogs';
import { openPickCollection } from '@/features/brainrot/ig/CollectionSheets';
import { useIg, type IgApi } from '@/features/brainrot/ig/IgBridge';
import { mediaInfo, patchViewerItem, setLiked, setSaved, useViewerStore, type ViewerItem, type ViewerSlide } from '@/features/brainrot/ig/media';
import { reactWithPicker, useReactions } from '@/features/brainrot/ig/ReactionSheet';
import { CHROME_UA } from '@/features/brainrot/x/XBridge';
import { t } from '@/i18n';
import { colors, fonts, radius } from '@/theme/tokens';

/** Lo libre arriba (✕, "de …", "2 / 4") y abajo (@autor y puntitos) alrededor de la imagen */
const TOP = 60;
const BOTTOM = 78;
const SIDE = 14;

/**
 * Un video entero dentro de la caja, con bordes redondeados. Su proporción sale del propio video
 * (en un carrusel mixto cada uno tiene la suya); hasta saberla, la del post.
 */
function Video({ uri, box, ratio: fallback }: { uri: string; box: { width: number; height: number }; ratio?: number | null }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    const read = (size?: { width: number; height: number } | null) => {
      const r = size && size.height > 0 ? size.width / size.height : 0;
      if (Number.isFinite(r) && r > 0) setRatio(r);
    };
    read(player.videoTrack?.size);
    const sub = player.addListener('videoTrackChange', ({ videoTrack }) => read(videoTrack?.size));
    return () => sub.remove();
  }, [player]);
  const fit = fitContain(box.width, box.height, ratio ?? fallback);
  return (
    // sin fondo: si todavía no se sabe la proporción, las franjas del "contain" quedan del color del papel
    <View style={{ width: fit.width, height: fit.height, borderRadius: radius.photo, overflow: 'hidden' }}>
      <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={false} surfaceType="textureView" />
    </View>
  );
}

/** Último recurso: el embed público de Instagram, a pantalla completa */
function Embed({ code }: { code: string }) {
  return (
    <WebView
      source={{ uri: `https://www.instagram.com/reel/${code}/embed/` }}
      userAgent={CHROME_UA}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      domStorageEnabled
      onShouldStartLoadWithRequest={(r) => {
        if (r.url.includes('/embed') || r.url.startsWith('about:') || r.url.includes('cdninstagram') || r.url.includes('fbcdn')) return true;
        Linking.openURL(r.url);
        return false;
      }}
      style={{ flex: 1, backgroundColor: colors.paper }}
    />
  );
}

/** Botón redondo de papel sobre la imagen: se lee igual sobre el crema y sobre un video oscuro */
function Action({ children, ...p }: Omit<ComponentProps<typeof Press>, 'style'>) {
  return (
    <Press
      {...p}
      accessibilityRole="button"
      style={{
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: colors.card,
        alignItems: 'center',
        justifyContent: 'center',
        elevation: 3,
        shadowColor: colors.shadow,
        shadowOpacity: 0.18,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
      }}
    >
      {children}
    </Press>
  );
}

/** Las imágenes del post: el carrusel entero, o la única foto/video como una sola página */
const slidesOf = (item: ViewerItem): ViewerSlide[] =>
  item.slides?.length ? item.slides : item.video || item.image ? [{ image: item.image, video: item.video }] : [];

/** Busca el video del reel por la API de la web (con su id) */
async function resolve(ig: IgApi, item: ViewerItem) {
  if (item.pk) {
    const info = await mediaInfo(ig, item.pk).catch(() => null);
    // si mientras tanto tocó me gusta o guardar, gana lo que tocó
    const now = useViewerStore.getState().items.find((i) => i.key === item.key);
    if (info)
      return patchViewerItem(item.key, {
        video: info.video,
        image: info.image ?? item.image,
        slides: info.slides ?? item.slides,
        saved: now?.saved ?? info.saved,
        liked: now?.liked ?? info.liked,
        author: item.author ?? info.author,
        resolved: true,
      });
  }
  patchViewerItem(item.key, { failed: true });
}

function Page({
  item,
  active,
  height,
  width,
  onZoomChange,
  onSlide,
}: {
  item: ViewerItem;
  active: boolean;
  height: number;
  width: number;
  onZoomChange: (z: boolean) => void;
  /** la página que estás mirando avisa qué imagen ves y cuántas tiene (para el "2 / 4" de arriba) */
  onSlide: (at: number, count: number) => void;
}) {
  const ig = useIg();
  const insets = useSafeAreaInsets();
  const reaction = useReactions((r) => (item.messageId ? r[item.messageId] : undefined));
  const [resolving, setResolving] = useState(false);
  const canReact = !!item.threadId && !!item.messageId && !!item.from;

  useEffect(() => {
    if (!active || item.video || item.slides || item.failed || item.resolved || resolving) return;
    // solo se busca el que estás mirando (abrirlo desde la página es lento y ocupa a Instagram)
    setResolving(true);
    resolve(ig, item).finally(() => setResolving(false));
  }, [active, item, ig, resolving]);

  const react = () => canReact && reactWithPicker(ig, item.threadId!, item.messageId!, item.from!);

  const toggleLike = async (on = !item.liked) => {
    if (!item.code || on === !!item.liked) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    patchViewerItem(item.key, { liked: on });
    try {
      await setLiked(ig, item, on);
    } catch (e) {
      patchViewerItem(item.key, { liked: !on });
      notify(on ? t('ig.likeFailed') : t('ig.unlikeFailed'), e instanceof Error ? e.message : String(e));
    }
  };
  // doble toque da me gusta, como en Instagram (nunca lo saca); mantener apretado reacciona en el chat
  const likeByTap = item.code ? () => void toggleLike(true) : undefined;
  const holdToReact = canReact ? () => void react() : undefined;

  const toggleSave = async () => {
    if (!item.code) return;
    const on = !item.saved;
    patchViewerItem(item.key, { saved: on });
    try {
      await setSaved(ig, item, on);
    } catch (e) {
      patchViewerItem(item.key, { saved: !on });
      notify(on ? t('ig.reel.saveFailed') : t('ig.reel.unsaveFailed'), e instanceof Error ? e.message : String(e));
    }
  };

  // toques sobre un video (las fotos los manejan junto con su zoom): gesture-handler, no un Pressable que pelee con el deslizar
  const videoTaps = (() => {
    const g: Parameters<typeof Gesture.Simultaneous> = [];
    if (likeByTap) g.push(Gesture.Tap().numberOfTaps(2).runOnJS(true).onEnd(likeByTap));
    if (holdToReact) g.push(Gesture.LongPress().minDuration(350).runOnJS(true).onStart(holdToReact));
    return g.length ? Gesture.Simultaneous(...g) : Gesture.Tap().enabled(false);
  })();

  const slides = slidesOf(item);
  const showsGallery = !(item.failed && item.code) && slides.length > 0;
  // solo la activa avisa; al volverse activa (o al llegar sus imágenes) avisa enseguida la que muestra
  const reportSlide = useCallback((i: number) => onSlide(i, slides.length), [onSlide, slides.length]);
  useEffect(() => {
    if (active && !showsGallery) onSlide(0, 0);
  }, [active, showsGallery, onSlide]);
  const frame = { top: insets.top + TOP, bottom: insets.bottom + BOTTOM, side: SIDE };
  const hint = [item.code && t('ig.reel.doubleTapHint'), canReact && t('ig.reel.holdToReact')].filter(Boolean).join(', ') || undefined;

  const body =
    item.failed && item.code ? (
      active ? (
        <View style={{ flex: 1, paddingTop: frame.top, paddingBottom: frame.bottom }}>
          <Embed code={item.code} />
        </View>
      ) : null
    ) : showsGallery ? (
      <Gallery
        items={slides}
        keyOf={(_, i) => String(i)}
        width={width}
        height={height}
        frame={frame}
        dotsBottom={insets.bottom + 46}
        onZoomChange={onZoomChange}
        onIndexChange={active ? reportSlide : undefined}
        slideLabel={slides.length > 1 ? (i) => t('ig.reel.slide', { n: i + 1, total: slides.length }) : undefined}
        renderSlide={(slide, _, { current, box, onZoomChange: zoom }) => {
          if (active && current && slide.video) {
            return (
              <GestureDetector gesture={videoTaps}>
                <View style={{ width: box.width, height: box.height, alignItems: 'center', justifyContent: 'center' }} accessibilityHint={hint}>
                  <Video key={slide.video} uri={slide.video} box={box} ratio={item.ratio} />
                </View>
              </GestureDetector>
            );
          }
          return slide.image ? (
            <ZoomPhoto
              uri={slide.image}
              width={box.width}
              height={box.height}
              ratio={item.ratio}
              onZoomChange={zoom}
              onDoubleTap={likeByTap}
              onLongPress={holdToReact}
              accessibilityLabel={hint}
            />
          ) : null;
        }}
      />
    ) : null;

  return (
    <View style={{ height, width, backgroundColor: colors.paper }}>
      {body}
      {active && !item.video && !item.slides && !item.failed && !item.resolved && (
        <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
          <ActivityIndicator color={colors.moss} size="large" />
        </View>
      )}
      {item.failed && !item.code && !item.image && (
        <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
          <Text style={{ fontFamily: fonts.bodySemi, color: colors.inkSoft }}>{t('ig.reel.openFailed')}</Text>
        </View>
      )}

      <View style={{ position: 'absolute', right: SIDE + 6, bottom: insets.bottom + BOTTOM + 10, gap: 12, alignItems: 'center' }}>
        {!!item.code && (
          <Action onPress={() => toggleLike()} accessibilityLabel={item.liked ? t('ig.unlike') : t('ig.like')} accessibilityState={{ selected: !!item.liked }}>
            <Icon name={item.liked ? 'heartFill' : 'heart'} size={26} color={item.liked ? colors.rose : colors.ink} />
          </Action>
        )}
        {canReact && (
          // reaccionar en el chat (lo ve quien te lo mandó)
          <Action onPress={react} accessibilityLabel={t('ig.reel.reactInChat')}>
            {reaction ? <Text style={{ fontSize: 24 }}>{reaction}</Text> : <Icon name="smile" size={25} color={colors.ink} />}
          </Action>
        )}
        {!!item.code && (
          <Action
            onPress={toggleSave}
            // mantener apretado: elegir colección (como en Instagram)
            onLongPress={item.pk ? () => openPickCollection(ig, item.pk!, item.collectionId) : undefined}
            delayLongPress={350}
            accessibilityLabel={item.saved ? t('ig.reel.unsave') : t('ig.reel.save')}
            accessibilityHint={t('ig.reel.holdToPickCollection')}
          >
            <Icon name={item.saved ? 'bookmarkFill' : 'bookmark'} size={25} color={item.saved ? colors.moss : colors.ink} />
          </Action>
        )}
      </View>
      {!!item.author && (
        <Text numberOfLines={1} style={{ position: 'absolute', left: SIDE + 4, right: 90, bottom: insets.bottom + 14, fontFamily: fonts.bodyBold, fontSize: 15, color: colors.ink }}>
          @{item.author}
        </Text>
      )}
    </View>
  );
}

/**
 * Reels y posts a pantalla completa sobre el papel (DIS-14), como las stories: deslizás para pasar al siguiente
 * y de costado entre las imágenes de un carrusel. Quien lo abre deja la lista en useViewerStore
 * (reels del chat, guardados o cómics) y pasa por dónde empezar.
 */
export default function ReelViewer() {
  const { height, width } = useWindowDimensions();
  const params = useLocalSearchParams<{ start?: string; url?: string; from?: string }>();
  const stored = useViewerStore((s) => s.items);
  // compatibilidad: un video suelto por dirección
  const items = useMemo<ViewerItem[]>(
    () =>
      params.url
        ? [{ key: params.url, code: null, pk: null, video: params.url, image: null, author: null, from: params.from ?? null }]
        : stored,
    [params.url, params.from, stored],
  );
  const start = Math.min(Number(params.start ?? 0) || 0, Math.max(items.length - 1, 0));
  const [index, setIndex] = useState(start);
  // con una foto agrandada no se pasa al post siguiente (arrastrar mueve la foto)
  const [zoomed, setZoomed] = useState(false);
  // "2 / 4" de arriba = la imagen del post que estás mirando (DIS-14), no el post
  const [slide, setSlide] = useState({ at: 0, count: 0 });
  const onSlide = useCallback((at: number, count: number) => setSlide((s) => (s.at === at && s.count === count ? s : { at, count })), []);
  const current = items[index];
  const onView = useViewerStore((s) => s.onView);

  // quien lo abrió se entera de cada post que mirás (cómics: deja de ser nuevo)
  useEffect(() => {
    if (current) onView?.(current);
  }, [current, onView]);
  // al cerrarse se olvida: el próximo que lo abra (chat, guardados) no lo hereda. La lista también (puede ser
  // larga: todos los guardados), salvo que ya la haya cambiado otro que lo abrió, o que fuera un video suelto
  const shown = useRef(stored);
  shown.current = stored;
  const loose = !!params.url;
  const looseRef = useRef(loose);
  looseRef.current = loose;
  useEffect(
    () => () =>
      useViewerStore.setState((s) => (!looseRef.current && s.items === shown.current ? { onView: undefined, items: [] } : { onView: undefined })),
    [],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper }}>
      <FlatList
        data={items}
        keyExtractor={(i) => i.key}
        pagingEnabled
        decelerationRate="fast"
        disableIntervalMomentum
        scrollEnabled={!zoomed}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        initialScrollIndex={start}
        getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
        windowSize={3}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        onMomentumScrollEnd={(e) => {
          setIndex(Math.round(e.nativeEvent.contentOffset.y / height));
          setZoomed(false);
        }}
        renderItem={({ item, index: i }) => <Page item={item} active={i === index} height={height} width={width} onZoomChange={setZoomed} onSlide={onSlide} />}
      />
      <ViewerTop onClose={() => router.back()} at={slide.at} count={slide.count}>
        {!!current?.from && (
          <Text numberOfLines={1} style={{ fontFamily: fonts.title, fontSize: 17, color: colors.ink }}>
            {t('ig.reel.from', { name: current.from })}
          </Text>
        )}
      </ViewerTop>
    </View>
  );
}
