import { differenceInMinutes } from 'date-fns';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useEvent } from 'expo';
import * as Clipboard from 'expo-clipboard';
import { useVideoPlayer, VideoView } from 'expo-video';
import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from '@/components/Icon';
import { Press } from '@/components/Press';
import { toast } from '@/components/UndoToast';
import { t } from '@/i18n';
import { fmt } from '@/lib/dates';
import { colors, fonts, radius } from '@/theme/tokens';
import { openPhotos, photoSize } from './photos';
import { openXUser } from './nav';
import { formatCount } from './syndication';
import { cleanTweetUrl } from './timeline';
import { useXStore } from './store';
import { baseLang } from './translate';
import type { QuotedTweet, Tweet, TweetVideo, XToggle } from './types';

export function ago(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const m = differenceInMinutes(new Date(), d);
  if (m < 1) return t('x.ago.now');
  if (m < 60) return t('x.ago.minutes', { n: m });
  if (m < 24 * 60) return t('x.ago.hours', { n: Math.floor(m / 60) });
  // "23 ago." se leía como "hace 23": mes con punto, y el año si no es este
  return fmt(d, d.getFullYear() === new Date().getFullYear() ? t('x.ago.dateThisYear') : t('x.ago.dateOtherYear'));
}

function Avatar({ tweet, size = 40 }: { tweet: Pick<Tweet, 'avatar' | 'name' | 'handle'>; size?: number }) {
  if (tweet.avatar)
    return (
      <Image
        source={{ uri: tweet.avatar }}
        cachePolicy="disk"
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.paperDeep }}
      />
    );
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.blush,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontFamily: fonts.title, color: colors.ink }}>{(tweet.name || tweet.handle).charAt(0).toUpperCase()}</Text>
    </View>
  );
}

const clampRatio = (r: number) => Math.min(2, Math.max(0.8, r));

/** Ancho disponible para las fotos (lo mide Media y lo usan los marcos) */
const MediaWidth = createContext(0);

/**
 * Marco con tamaño en píxeles para cada foto o video. En Android (Fabric), un marco con ancho en %
 * y aspectRatio adentro de una fila con wrap ocupa lugar pero no se dibuja: por eso se mide y se fija.
 */
function Frame({ square, ratio, children }: { square: boolean; ratio: number; children: ReactNode }) {
  const total = useContext(MediaWidth);
  if (!total) return null;
  const width = square ? Math.floor((total - 4) / 2) : total;
  const height = Math.round(square ? width : width / ratio);
  return <View style={{ width, height, backgroundColor: colors.paperDeep }}>{children}</View>;
}

/** La imagen ocupa todo el marco. Sin bordes redondeados: en Android ese recorte también la hacía desaparecer */
const fill = StyleSheet.absoluteFillObject;

/** Una foto con su proporción real (entre 4:5 y 2:1); si no carga, un papel con "ver en X" */
function Photo({
  uri,
  square,
  url,
  ratio: known,
  onPress,
}: {
  uri: string;
  square: boolean;
  url?: string | null;
  ratio?: number;
  onPress?: () => void;
}) {
  const [ratio, setRatio] = useState(known ? clampRatio(known) : 16 / 10);
  // 0 = la URL pedida, 1 = reintento en tamaño chico, 2 = no hubo caso
  const [attempt, setAttempt] = useState(0);
  const small = photoSize(uri, 'small');
  const src = attempt === 1 ? small : uri;
  return (
    <Frame square={square} ratio={ratio}>
      {attempt >= 2 ? (
        <Press
          onPress={() => url && Linking.openURL(url)}
          accessibilityRole="link"
          accessibilityLabel={t('x.card.viewImageInX')}
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: colors.inkSoft }}>{t('x.card.imageFailed')}</Text>
        </Press>
      ) : (
        // tocarla la abre entera a pantalla completa
        <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="imagebutton" accessibilityLabel={t('x.card.viewPhoto')} style={fill}>
          <Image
            source={{ uri: src }}
            recyclingKey={src}
            contentFit="cover"
            cachePolicy="memory-disk"
            onLoad={(e) => !square && !known && e.source.width && setRatio(clampRatio(e.source.width / e.source.height))}
            // si ya era la chica, no hay otro tamaño que probar
            onError={() => setAttempt((n) => (n === 0 && small === uri ? 2 : n + 1))}
            style={fill}
          />
        </Pressable>
      )}
    </Frame>
  );
}

const duration = (ms?: number) => {
  if (!ms) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Botón redondo sobre el video */
function VideoButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(29,26,25,0.6)', alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={20} color={colors.card} stroke={2.2} />
    </Press>
  );
}

/**
 * El reproductor solo existe mientras se está mirando el video. Controles propios y siempre a mano
 * (los nativos se escondían y eran chicos): tocar el video pausa, botones de sonido y pantalla completa, ✕ lo cierra
 */
function Player({ video, onClose }: { video: TweetVideo; onClose: () => void }) {
  const ref = useRef<VideoView>(null);
  const player = useVideoPlayer(video.url, (p) => {
    p.loop = video.gif;
    p.muted = video.gif;
    p.play();
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { muted } = useEvent(player, 'mutedChange', { muted: player.muted });
  const view = (
    <VideoView
      ref={ref}
      player={player}
      style={{ width: '100%', height: '100%' }}
      contentFit="contain"
      nativeControls={false}
      fullscreenOptions={{ enable: true }}
      allowsPictureInPicture={false}
      // adentro de una lista, la superficie normal queda debajo de la tarjeta y no se ve
      surfaceType="textureView"
    />
  );
  if (video.gif) return view;
  // al terminar queda parado al final: ▶ lo vuelve a empezar
  const toggle = () => {
    if (isPlaying) return player.pause();
    if (player.duration > 0 && player.currentTime >= player.duration - 0.25) player.replay();
    else player.play();
  };
  return (
    <View style={fill}>
      {view}
      <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={isPlaying ? t('x.card.pause') : t('x.card.play')} style={fill}>
        {!isPlaying && (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: 'rgba(255,253,246,0.9)', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="play" size={24} color={colors.ink} />
            </View>
          </View>
        )}
      </Pressable>
      <View style={{ position: 'absolute', top: 8, right: 8 }}>
        <VideoButton icon="close" label={t('x.card.closeVideo')} onPress={onClose} />
      </View>
      <View style={{ position: 'absolute', bottom: 8, right: 8, flexDirection: 'row', gap: 8 }}>
        <VideoButton icon={isPlaying ? 'pause' : 'play'} label={isPlaying ? t('x.card.pause') : t('x.card.play')} onPress={toggle} />
        <VideoButton
          icon={muted ? 'volumeOff' : 'volume'}
          label={muted ? t('x.card.unmute') : t('x.card.mute')}
          onPress={() => {
            player.muted = !player.muted;
          }}
        />
        <VideoButton icon="expand" label={t('x.card.fullscreen')} onPress={() => ref.current?.enterFullscreen()} />
      </View>
    </View>
  );
}

/** Miniatura con ▶; al tocarla se reproduce ahí mismo (uno a la vez). Los gifs arrancan solos y en loop */
function Video({
  id,
  poster,
  video,
  square,
  ratio,
  url,
}: {
  id: string;
  poster: string;
  video: TweetVideo | null;
  square: boolean;
  ratio?: number;
  url?: string | null;
}) {
  const playing = useXStore((s) => s.playingId === id);
  const setPlaying = useXStore((s) => s.setPlaying);
  const r = ratio ? clampRatio(ratio) : 16 / 9;
  if ((playing || video?.gif) && video) {
    return (
      <Frame square={square} ratio={r}>
        <Player video={video} onClose={() => setPlaying(null)} />
      </Frame>
    );
  }
  return (
    <Frame square={square} ratio={r}>
      <Image source={{ uri: poster }} recyclingKey={poster} contentFit="cover" cachePolicy="memory-disk" style={fill} />
      <Press
        onPress={() => (video ? setPlaying(id) : url && Linking.openURL(url))}
        accessibilityRole="button"
        accessibilityLabel={video ? t('x.card.playVideo') : t('x.card.viewVideoInX')}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
      >
        <View
          style={{
            width: 54,
            height: 54,
            borderRadius: 27,
            backgroundColor: 'rgba(255,253,246,0.9)',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="play" size={24} color={colors.ink} />
        </View>
        {!!video?.durationMs && (
          <Text
            style={{
              position: 'absolute',
              left: 8,
              bottom: 8,
              fontFamily: fonts.bodyBold,
              fontSize: 11,
              color: colors.card,
              backgroundColor: 'rgba(40,36,30,0.6)',
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderRadius: 6,
            }}
          >
            {duration(video.durationMs)}
          </Text>
        )}
      </Press>
    </Frame>
  );
}

function Media({
  id,
  urls,
  url,
  ratios,
  videos,
}: {
  id: string;
  urls: string[];
  url?: string | null;
  ratios?: number[];
  videos?: (TweetVideo | null)[];
}) {
  const [width, setWidth] = useState(0);
  if (urls.length === 0) return null;
  const square = urls.length > 1;
  const isVideo = (u: string, i: number) => videos?.[i] !== undefined && (!!videos?.[i] || /video_thumb|tweet_video/.test(u));
  const photos = urls.filter((u, i) => !isVideo(u, i));
  // X deja hasta 20 fotos por post: se ven las primeras 4 en 2×2 y la cuarta dice "+N" (el visor pagina todas)
  const shown = urls.slice(0, MAX_TILES);
  const extra = urls.length - shown.length;
  // tocar la del "+N" abre el visor en esa foto (o en la siguiente foto, si la cuarta es un video)
  const morePhoto = urls.slice(MAX_TILES - 1).find((u, k) => !isVideo(u, MAX_TILES - 1 + k));
  return (
    <View onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
      <MediaWidth.Provider value={width}>
        {shown.map((u, i) => {
          const tile = isVideo(u, i) ? (
            <Video key={u} id={`${id}:${i}`} poster={u} video={videos?.[i] ?? null} square={square} ratio={ratios?.[i]} url={url} />
          ) : (
            <Photo
              key={`${id}:${i}:${u}`}
              uri={u}
              square={square}
              url={url}
              ratio={ratios?.[i]}
              onPress={() => openPhotos(photos, photos.indexOf(u))}
            />
          );
          if (!extra || i !== MAX_TILES - 1) return tile;
          return (
            <View key={`${id}:more`}>
              {tile}
              <Pressable
                onPress={() => morePhoto && openPhotos(photos, photos.indexOf(morePhoto))}
                disabled={!morePhoto}
                // si lo que sigue son solo videos, el "+N" no tapa los toques: el video de abajo se puede reproducir
                pointerEvents={morePhoto ? 'auto' : 'none'}
                accessibilityRole="imagebutton"
                accessibilityLabel={t('x.card.morePhotos', { n: extra })}
                style={[fill, { backgroundColor: 'rgba(29,26,25,0.45)', alignItems: 'center', justifyContent: 'center' }]}
              >
                <Text style={{ fontFamily: fonts.title, fontSize: 26, color: colors.card }}>+{extra}</Text>
              </Pressable>
            </View>
          );
        })}
      </MediaWidth.Provider>
    </View>
  );
}

/** Cuántas fotos o videos se dibujan en la tarjeta (el resto, con "+N" y en el visor) */
export const MAX_TILES = 4;

/** Texto del tweet: traducido si X lo tradujo, con un toque para ver el original */
function TweetText({ id, text, lang, small, lines }: { id: string | null; text: string; lang?: string; small?: boolean; lines?: number }) {
  // una traducción ya guardada no se muestra si ahora elegiste no traducir ese idioma
  const tr = useXStore((s) => {
    const t = id ? s.translations[id] : undefined;
    return t && !s.noTranslate.includes(t.lang ?? baseLang(lang)) ? t : undefined;
  });
  const original = useXStore((s) => (id ? !!s.showOriginal[id] : false));
  const toggleOriginal = useXStore((s) => s.toggleOriginal);
  if (!text) return null;
  const style = small
    ? { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.ink }
    : { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.ink };
  return (
    <View style={{ gap: 2 }}>
      <Text style={style} numberOfLines={lines}>
        {tr && !original ? tr.text : text}
      </Text>
      {tr && (
        <Text
          onPress={() => toggleOriginal(id!)}
          suppressHighlighting
          accessibilityRole="button"
          style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: colors.moss, paddingVertical: 4 }}
        >
          {original ? t('x.card.showTranslation') : t('x.card.translatedFrom', { lang: tr.from })}
        </Text>
      )}
    </View>
  );
}

/** El tweet citado, como una tarjetita adentro de la otra */
function QuotedCard({ quoted, onOpen }: { quoted: QuotedTweet; onOpen?: (q: QuotedTweet) => void }) {
  const body = (
    <View style={{ borderWidth: 1.5, borderColor: colors.sage, borderRadius: 14, padding: 10, gap: 6, backgroundColor: colors.paper }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Avatar tweet={quoted} size={20} />
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13, color: colors.ink, flexShrink: 1 }} numberOfLines={1}>
          {quoted.name}
        </Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.inkSoft, flexShrink: 1 }} numberOfLines={1}>
          @{quoted.handle}
          {quoted.time ? ` · ${ago(quoted.time)}` : ''}
        </Text>
      </View>
      <TweetText id={quoted.id} text={quoted.text} lang={quoted.lang} small lines={4} />
      {quoted.media[0] && <Media id={`q${quoted.id}`} urls={[quoted.media[0]]} url={quoted.url} videos={quoted.videos?.slice(0, 1)} />}
    </View>
  );
  if (!onOpen || !quoted.id) return body;
  return (
    <Press onPress={() => onOpen(quoted)} accessibilityRole="button" accessibilityLabel={t('x.card.quotedA11y', { name: quoted.name, text: quoted.text })}>
      {body}
    </Press>
  );
}

function Action({
  icon,
  label,
  active,
  activeColor,
  onPress,
  a11y,
}: {
  icon: 'reply' | 'repeat' | 'heart' | 'heartFill' | 'bookmark' | 'bookmarkFill' | 'link';
  label: string;
  active?: boolean;
  activeColor?: string;
  onPress: () => void;
  a11y: string;
}) {
  const color = active ? (activeColor ?? colors.ink) : colors.inkSoft;
  return (
    <Press
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ selected: !!active }}
      // los que tienen número reservan lugar para que no salten al cambiar; los de solo ícono, un cuadrado centrado
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: label ? 'flex-start' : 'center', gap: 5, minHeight: 36, minWidth: label ? 56 : 36 }}
    >
      <Icon name={icon} size={18} color={color} />
      {!!label && <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13, color }}>{label}</Text>}
    </Press>
  );
}

/** Tweet con la estética de rem: papel crema, like en rosa, retweet en verde */
export function TweetCard({
  tweet,
  onToggle,
  onOpen,
  onOpenQuote,
  compact,
  onOpenAuthor = openXUser,
  social,
}: {
  tweet: Tweet;
  /** Tocar la foto o el nombre/@ del autor (por defecto abre su perfil, X-19) */
  onOpenAuthor?: (handle: string, hint: { name: string; avatar: string | null }) => void;
  /** Etiqueta de arriba en lugar de la del tweet ("retwitteaste" en tu perfil) */
  social?: string | null;
  onToggle: (action: XToggle) => void;
  onOpen?: () => void;
  /** Tocar el tweet citado */
  onOpenQuote?: (q: QuotedTweet) => void;
  compact?: boolean;
}) {
  const label = social === undefined ? tweet.social : social;
  const tap = (a: XToggle) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onToggle(a);
  };
  const body = (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: radius.card - 2,
        borderWidth: 1,
        borderColor: colors.line,
        padding: 14,
        gap: 8,
      }}
    >
      {!!label && (
        <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: colors.moss }} numberOfLines={1}>
          ↻ {label}
        </Text>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable
          onPress={() => onOpenAuthor(tweet.handle, { name: tweet.name, avatar: tweet.avatar })}
          disabled={!tweet.handle}
          hitSlop={4}
          accessibilityRole="link"
          accessibilityLabel={t('x.card.viewProfile', { name: tweet.name || '@' + tweet.handle })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}
        >
          <Avatar tweet={tweet} size={compact ? 32 : 40} />
          <View style={{ flexShrink: 1 }}>
            <Text style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.ink }} numberOfLines={1}>
              {tweet.name}
            </Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.inkSoft }} numberOfLines={1}>
              @{tweet.handle} · {ago(tweet.time)}
            </Text>
          </View>
        </Pressable>
      </View>
      <TweetText id={tweet.id} text={tweet.text} lang={tweet.lang} />
      <Media id={tweet.id} urls={tweet.media} url={tweet.url} ratios={tweet.mediaRatios} videos={tweet.videos} />
      {tweet.quoted && <QuotedCard quoted={tweet.quoted} onOpen={onOpenQuote} />}
      {/* repartidos a lo ancho, como en X: responder · RT · like · guardar · link */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Action icon="reply" label={countLabel(tweet.replyCount, tweet.replies)} onPress={() => onOpen?.()} a11y={t('x.card.viewReplies')} />
        <Action
          icon="repeat"
          label={countLabel(tweet.retweetCount, tweet.retweets)}
          active={tweet.retweeted}
          activeColor={colors.moss}
          onPress={() => tap(tweet.retweeted ? 'unretweet' : 'retweet')}
          a11y={tweet.retweeted ? t('x.card.undoRetweet') : t('x.card.retweet')}
        />
        <Action
          icon={tweet.liked ? 'heartFill' : 'heart'}
          label={countLabel(tweet.likeCount, tweet.likes)}
          active={tweet.liked}
          activeColor={colors.rose}
          onPress={() => tap(tweet.liked ? 'unlike' : 'like')}
          a11y={tweet.liked ? t('x.card.unlike') : t('x.card.like')}
        />
        <Action
          icon={tweet.bookmarked ? 'bookmarkFill' : 'bookmark'}
          label=""
          active={tweet.bookmarked}
          activeColor={colors.moss}
          onPress={() => tap(tweet.bookmarked ? 'unbookmark' : 'bookmark')}
          a11y={tweet.bookmarked ? t('x.card.unbookmark') : t('x.card.bookmark')}
        />
        <Action
          icon="link"
          label=""
          onPress={() => Clipboard.setStringAsync(cleanTweetUrl(tweet.handle, tweet.id)).then(() => toast(t('x.card.linkCopied')))}
          a11y={t('x.card.copyLink')}
        />
      </View>
    </View>
  );
  if (!onOpen) return body;
  return (
    <Press onPress={onOpen} accessibilityRole="button" accessibilityLabel={t('x.card.tweetA11y', { name: tweet.name, text: tweet.text })}>
      {body}
    </Press>
  );
}

/** El número si lo sabemos; si no, el texto tal como lo mostraba X */
const countLabel = (n: number | undefined, text: string) => (n !== undefined ? formatCount(n) : text);

export { applyToggle } from './toggle';
