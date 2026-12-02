import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Pressable, Text, TextInput, View } from 'react-native';
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { notify } from '@/components/sheets/dialogs';
import { useIg } from '@/features/brainrot/ig/IgBridge';
import { openHighlightPicker } from '@/features/brainrot/ig/HighlightSheets';
import { getStorySeen, markStorySeen, photoRemainingMs, replyToStory, setStoryLiked, unseenReels, useIgStore, type IgStoryItem, type IgStoryReel } from '@/features/brainrot/ig/inbox';
import { loadHighlightReel, useIgProfile } from '@/features/brainrot/ig/profile';
import { ago } from '@/features/brainrot/x/TweetCard';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';

const DARK = colors.viewer;

function VideoStory({ item, paused, progress, onEnd }: { item: IgStoryItem; paused: boolean; progress: SharedValue<number>; onEnd: () => void }) {
  const player = useVideoPlayer(item.video, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.1;
    p.play();
  });
  useEffect(() => {
    const end = player.addListener('playToEnd', onEnd);
    // si el video no carga, se pasa a la siguiente (si no, el visor queda trabado)
    const status = player.addListener('statusChange', ({ status }) => status === 'error' && onEnd());
    // la barrita de arriba avanza con el video
    const time = player.addListener('timeUpdate', ({ currentTime }) => {
      const total = player.duration || item.duration || 0;
      if (total > 0) progress.value = Math.min(currentTime / total, 1);
    });
    return () => {
      end.remove();
      status.remove();
      time.remove();
    };
  }, [player, onEnd, progress, item.duration]);
  useEffect(() => {
    if (paused) player.pause();
    else player.play();
  }, [paused, player]);
  return <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={false} surfaceType="textureView" />;
}

/** De dónde salen las stories: las de tus contactos (fila), la tuya de ahora, o tus destacadas (perfil) */
type Source = 'people' | 'mine' | 'highlight';

/** Las stories y el orden en que se recorren, fijos al abrir (si termina una carga, no cambian debajo) */
function initial(source: Source, user: string): { stories: Record<string, IgStoryReel>; order: string[]; start: string } {
  if (source === 'mine') {
    const m = useIgProfile.getState().mine;
    return { stories: m ? { [m.userId]: m } : {}, order: m ? [m.userId] : [], start: m?.userId ?? '' };
  }
  if (source === 'highlight') {
    const ids = useIgProfile.getState().highlights.map((h) => h.id);
    return { stories: useIgProfile.getState().reels, order: ids.includes(user) ? ids : [user], start: user };
  }
  // las personas van en el orden de la fila (marcar como vista no la mueve)
  const ids = unseenReels(useIgStore.getState().stories, getStorySeen()).map((r) => r.userId);
  return { stories: useIgStore.getState().stories, order: ids.includes(user) ? ids : [user, ...ids], start: user };
}

/**
 * Visor de stories a pantalla completa: tocá a la derecha para pasar, a la izquierda para volver,
 * mantené apretado para pausar. Abajo: responder y me gusta; en las tuyas, "destacar".
 * Las tuyas y las destacadas no se marcan como vistas ni se responden.
 */
export default function IgStory() {
  const insets = useSafeAreaInsets();
  const ig = useIg();
  const params = useLocalSearchParams<{ user: string; source?: Source }>();
  const source: Source = params.source ?? 'people';
  const own = source !== 'people';
  const [start] = useState(() => initial(source, params.user));
  const [stories, setStories] = useState(start.stories);
  const order = start.order;
  const user = start.start;
  // lo visto al abrir: cada persona arranca en la primera story que no viste
  const [seenAtOpen] = useState(getStorySeen);
  const firstUnseen = (id: string) => (own ? 0 : Math.max(0, stories[id]?.items.findIndex((x) => x.takenAt > (seenAtOpen[id] ?? 0)) ?? 0));
  const [who, setWho] = useState(user);
  // una sheet abierta encima (destacar) pausa la story
  const [sheet, setSheet] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [i, setI] = useState(() => firstUnseen(user));
  const reel = stories[who];
  const item = reel?.items[i];
  const progress = useSharedValue(0);
  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const [reply, setReply] = useState('');
  // me gusta que diste desde acá (por story), arriba de lo que dice Instagram
  const [likes, setLikes] = useState<Record<string, boolean>>({});
  const paused = held || typing || sheet;
  // soltar después de mantener apretado solo reanuda (no pasa de story)
  const wasHeld = useRef(false);

  // las destacadas se leen cuando llegás a cada una
  useEffect(() => {
    if (source !== 'highlight' || stories[who]) return;
    let alive = true;
    setLoadError(false);
    loadHighlightReel(ig, who)
      .then((r) => alive && setStories((s) => ({ ...s, [who]: r })))
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
  }, [ig, source, who, stories]);

  const next = () => {
    if (!reel) return router.back();
    if (i + 1 < reel.items.length) return setI(i + 1);
    const n = order.indexOf(who) + 1;
    if (n < order.length) {
      setWho(order[n]);
      setI(firstUnseen(order[n]));
    } else router.back();
  };
  const prev = () => {
    if (i > 0) return setI(i - 1);
    const p = order.indexOf(who) - 1;
    if (p >= 0) {
      setWho(order[p]);
      setI(Math.max(0, (stories[order[p]]?.items.length ?? 1) - 1));
    }
  };

  // cada story nueva arranca de cero y queda como vista (solo las de tus contactos)
  useEffect(() => {
    if (!item) return;
    if (!own) markStorySeen(who, item.takenAt);
    cancelAnimation(progress);
    progress.value = 0;
    setReply('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who, i, item?.id]);

  // las fotos pasan solas a los 5 s (lo que falta, si estaba pausada); los videos, al terminar
  useEffect(() => {
    if (!item || item.video) return;
    if (paused) return cancelAnimation(progress);
    progress.value = withTiming(1, { duration: photoRemainingMs(progress.value), easing: Easing.linear }, (done) => {
      if (done) runOnJS(next)();
    });
    return () => cancelAnimation(progress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who, i, paused, item?.id]);

  const bar = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  if (!reel || !item) {
    const loading = source === 'highlight' && !reel && !loadError;
    return (
      <View style={{ flex: 1, backgroundColor: DARK, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        {loading && <ActivityIndicator color={colors.card} />}
        {loadError && <Text style={{ fontFamily: fonts.body, color: colors.card }}>{t('ig.story.highlightFailed')}</Text>}
        <IconButton name="close" label={t('common.Close')} color={colors.card} onPress={() => router.back()} />
      </View>
    );
  }

  /** "Destacar" tu story: la sheet pausa la story mientras está abierta */
  const highlight = () => {
    setSheet(true);
    openHighlightPicker(ig, [item.pk], () => setSheet(false));
  };

  const liked = likes[item.id] ?? item.liked;
  const toggleLike = async () => {
    const on = !liked;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setLikes((l) => ({ ...l, [item.id]: on }));
    try {
      await setStoryLiked(ig, item.pk, on);
    } catch (e) {
      setLikes((l) => ({ ...l, [item.id]: !on }));
      notify(on ? t('ig.likeFailed') : t('ig.unlikeFailed'), e instanceof Error ? e.message : String(e));
    }
  };

  const send = async () => {
    const body = reply.trim();
    if (!body) return;
    setReply('');
    try {
      await replyToStory(ig, { pk: item.pk, ownerId: reel.userId }, body);
      notify(t('ig.story.replySent'), t('ig.story.replySentMsg', { name: reel.username }));
    } catch (e) {
      setReply(body);
      notify(t('ig.notSent'), e instanceof Error ? e.message : String(e));
    }
  };

  const tapZone = (go: () => void) => ({
    onPress: () => {
      if (wasHeld.current) return;
      // con el teclado abierto, tocar la story solo lo cierra (no pasa de story ni borra lo escrito)
      if (typing) return Keyboard.dismiss();
      go();
    },
    onLongPress: () => {
      wasHeld.current = true;
      setHeld(true);
    },
    onPressIn: () => (wasHeld.current = false),
    onPressOut: () => setHeld(false),
    delayLongPress: 220,
  });

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: DARK }} behavior="padding">
      <View style={{ flex: 1 }}>
        {item.video ? (
          <VideoStory key={item.id} item={item} paused={paused} progress={progress} onEnd={next} />
        ) : (
          <Image source={{ uri: item.image ?? undefined }} contentFit="contain" style={{ flex: 1 }} />
        )}
        <View style={{ position: 'absolute', inset: 0, flexDirection: 'row' }}>
          <Pressable style={{ flex: 1 }} {...tapZone(prev)} accessibilityRole="button" accessibilityLabel={t('ig.story.prev')} accessibilityHint={t('ig.story.holdToPause')} />
          <Pressable style={{ flex: 2 }} {...tapZone(next)} accessibilityRole="button" accessibilityLabel={t('ig.story.next')} accessibilityHint={t('ig.story.holdToPause')} />
        </View>
        {/* mientras está pausada se esconde todo, como en Instagram */}
        <View style={{ position: 'absolute', top: insets.top + 8, left: 10, right: 10, gap: 10, opacity: held ? 0 : 1 }} pointerEvents="box-none">
          <View style={{ flexDirection: 'row', gap: 3 }} pointerEvents="none">
            {reel.items.map((it, k) => (
              <View key={it.id} style={{ flex: 1, height: 2.5, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' }}>
                {k < i ? <View style={{ flex: 1, backgroundColor: colors.card }} /> : k === i ? <Animated.View style={[{ height: 2.5, backgroundColor: colors.card }, bar]} /> : null}
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {reel.avatar && <Image source={{ uri: reel.avatar }} style={{ width: 32, height: 32, borderRadius: 16 }} />}
            <Text numberOfLines={1} style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.card, flexShrink: 1 }}>
              {reel.title ?? reel.username}
            </Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 13, color: 'rgba(255,255,255,0.7)', flex: 1 }}>{ago(new Date(item.takenAt * 1000).toISOString())}</Text>
            <IconButton name="close" label={t('common.Close')} color={colors.card} onPress={() => router.back()} />
          </View>
        </View>
      </View>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingTop: 8, paddingBottom: insets.bottom + 10, opacity: held ? 0 : 1 }}
      >
        {own ? (
          <>
            <View style={{ flex: 1 }} />
            {source === 'mine' && (
              <Press
                onPress={highlight}
                accessibilityRole="button"
                accessibilityLabel={t('ig.story.highlightA11y')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)', paddingHorizontal: 16, minHeight: 44 }}
              >
                <Icon name="heart" size={18} color={colors.card} />
                <Text style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.card }}>{t('ig.highlight')}</Text>
              </Press>
            )}
          </>
        ) : item.canReply ? (
          <TextInput
            value={reply}
            onChangeText={setReply}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            placeholder={t('ig.story.replyPlaceholder', { name: reel.username })}
            placeholderTextColor="rgba(255,255,255,0.6)"
            returnKeyType="send"
            onSubmitEditing={send}
            style={{
              flex: 1,
              minHeight: 44,
              borderRadius: 22,
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.5)',
              paddingHorizontal: 16,
              fontFamily: fonts.body,
              fontSize: 15,
              color: colors.card,
            }}
          />
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {own ? null : reply.trim() ? (
          <IconButton name="send" label={t('ig.story.sendReply')} color={colors.card} onPress={send} />
        ) : (
          <Press onPress={toggleLike} accessibilityRole="button" accessibilityLabel={liked ? t('ig.unlike') : t('ig.like')} accessibilityState={{ selected: liked }}>
            <Icon name={liked ? 'heartFill' : 'heart'} size={30} color={liked ? colors.rose : colors.card} />
          </Press>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}
