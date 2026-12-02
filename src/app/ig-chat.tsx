import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, FlatList, Text, TextInput, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, runOnJS, useAnimatedKeyboard, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/Button';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { notify } from '@/components/sheets/dialogs';
import { Muted, Title } from '@/components/Text';
import { ChatLoading } from '@/features/brainrot/ig/ChatLoading';
import { useIg, useIgReady } from '@/features/brainrot/ig/IgBridge';
import {
  bubbleReactions,
  cachedThread,
  getThreadSeen,
  holdThread,
  loadOlder,
  loadThread,
  markThreadSeen,
  sendMessage,
  timeline,
  useIgStore,
  type IgMessage,
  type IgTimelineRow,
} from '@/features/brainrot/ig/inbox';
import { shortcodeToPk, useViewerStore, type ViewerItem } from '@/features/brainrot/ig/media';
import { replyLabel, replySnippet, replyTo, type IgReply } from '@/features/brainrot/ig/parse';
import { toast } from '@/components/UndoToast';
import { reactWithPicker, useReactions } from '@/features/brainrot/ig/ReactionSheet';
import { setOpenChat } from '@/features/notify/ig';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { safePush } from '@/lib/nav';

/** Reels y posts compartidos: se abren en el visor a pantalla completa */
const opensInViewer = (m: IgMessage) => (m.kind === 'clip' || m.kind === 'post') && !!m.code;

/** Mientras el chat está abierto se relee cada tanto (los mensajes nuevos aparecen solos) */
const POLL_MS = 10 * 1000;

/** Un mensaje que se está mandando ("mandando…"), con la cita si es una respuesta */
interface Pending {
  key: number;
  body: string;
  reply: IgReply | null;
}

/** Cuánto hay que deslizar un mensaje para responderlo, y hasta dónde se corre (dp) */
const REPLY_AT = 56;
const REPLY_MAX = 80;

/**
 * Deslizar un mensaje a la derecha lo elige como respuesta (IG-22): pasado el umbral vibra y, al soltar, vuelve solo.
 * Pide 14 dp de costado antes que 12 de alto: el scroll de la lista, el toque (reels, fotos, citas) y el
 * mantener apretado para reaccionar (IG-10) siguen andando. Corre en el hilo de UI (no redibuja mientras se mueve).
 */
function SwipeToReply({ onReply, children }: { onReply: () => void; children: ReactNode }) {
  const x = useSharedValue(0);
  const passed = useSharedValue(false);
  const replyRef = useRef(onReply);
  replyRef.current = onReply;
  const gesture = useMemo(() => {
    const reply = () => replyRef.current();
    const buzz = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    return Gesture.Pan()
      .activeOffsetX(14)
      .failOffsetX(-14)
      .failOffsetY([-12, 12])
      .onUpdate((e) => {
        // se resiste un poco, como en Instagram, y no pasa de REPLY_MAX
        const v = Math.min(Math.max(e.translationX * 0.6, 0), REPLY_MAX);
        x.value = v;
        const over = v >= REPLY_AT;
        if (over !== passed.value) {
          passed.value = over;
          if (over) runOnJS(buzz)();
        }
      })
      .onEnd(() => {
        if (passed.value) runOnJS(reply)();
      })
      .onFinalize(() => {
        passed.value = false;
        x.value = withTiming(0, { duration: 200 });
      });
  }, [x, passed]);
  const move = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }],
  }));
  const hint = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [16, REPLY_AT], [0, 1], 'clamp'),
    transform: [{ scale: interpolate(x.value, [16, REPLY_AT], [0.6, 1], 'clamp') }],
  }));
  return (
    <GestureDetector gesture={gesture}>
      <View>
        {/* el ícono que aparece detrás, a la izquierda (el mensaje se corre a la derecha, sea tuyo o no) */}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 2,
              justifyContent: 'center',
            },
            hint,
          ]}
        >
          <View
            style={{
              width: 30,
              height: 30,
              borderRadius: 15,
              backgroundColor: colors.paperDeep,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="reply" size={16} color={colors.inkSoft} />
          </View>
        </Animated.View>
        <Animated.View style={move}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
}

/**
 * La cita arriba de una respuesta, como Instagram: "respondiste a Ana" y, abajo, el mensaje original recortado
 * (o "una foto", "un reel") en una pastilla apagada del papel. Tocarla salta al mensaje si está cargado.
 */
function ReplyQuote({ mine, reply: r, fallback, onPress }: { mine: boolean; reply: IgReply; fallback: string; onPress?: () => void }) {
  const snippet = replySnippet(r);
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('ig.reply.jumpA11y', { text: snippet })}
      style={{
        maxWidth: '75%',
        alignItems: mine ? 'flex-end' : 'flex-start',
        marginBottom: -4,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          marginHorizontal: 8,
          marginBottom: 3,
        }}
      >
        <Icon name="reply" size={11} color={colors.inkFaint} />
        <Text
          style={{
            fontFamily: fonts.bodySemi,
            fontSize: 11.5,
            color: colors.inkFaint,
          }}
        >
          {replyLabel({ mine, reply: r }, fallback)}
        </Text>
      </View>
      <View
        style={{
          backgroundColor: colors.paperDeep,
          borderRadius: 16,
          borderLeftWidth: mine ? 0 : 3,
          borderRightWidth: mine ? 3 : 0,
          borderColor: r.mine ? colors.blushDeep : colors.sageLine,
          paddingHorizontal: 11,
          paddingTop: 6,
          paddingBottom: 10,
          opacity: 0.85,
        }}
      >
        <Text
          numberOfLines={2}
          style={{
            fontFamily: fonts.body,
            fontSize: 13,
            lineHeight: 18,
            color: colors.inkSoft,
          }}
        >
          {snippet}
        </Text>
      </View>
    </Press>
  );
}

/** Burbuja de un mensaje: texto, foto, post compartido o reel. Mantenerla apretada reacciona con un emoji */
function Bubble({
  m,
  showName,
  reactions,
  title,
  flash,
  onClip,
  onReact,
  onJump,
}: {
  m: IgMessage;
  showName: boolean;
  reactions: string[];
  /** nombre del chat (para "respondiste a …" si Instagram no dice de quién era) */
  title: string;
  /** el mensaje al que saltó una cita: se ilumina un momento */
  flash: boolean;
  onClip: () => void;
  onReact: () => void;
  onJump: (r: IgReply) => void;
}) {
  const glow = useSharedValue(0);
  useEffect(() => {
    if (flash) glow.value = withSequence(withTiming(1, { duration: 180 }), withTiming(1, { duration: 700 }), withTiming(0, { duration: 500 }));
  }, [flash, glow]);
  const glowStyle = useAnimatedStyle(() => ({
    backgroundColor: `rgba(201,122,139,${0.16 * glow.value})`,
  }));
  if (m.kind === 'info') {
    return (
      <Muted
        style={{
          textAlign: 'center',
          fontSize: 12,
          marginVertical: 6,
          paddingHorizontal: 20,
        }}
      >
        {m.text}
      </Muted>
    );
  }
  const bg = m.mine ? colors.blush : colors.card;
  const shared = m.kind === 'clip' || m.kind === 'post' || m.kind === 'story';
  const media = m.media ? (
    <View
      style={{
        width: 210,
        // reels y stories son verticales; las fotos y posts usan su proporción (con un tope)
        aspectRatio: m.kind === 'clip' || m.kind === 'story' ? 9 / 16 : 1 / Math.min(Math.max(m.ratio ?? 1.25, 0.6), 1.8),
        borderRadius: 14,
        backgroundColor: colors.paperDeep,
      }}
    >
      <Image source={{ uri: m.media }} recyclingKey={m.id} contentFit="cover" cachePolicy="memory-disk" style={{ position: 'absolute', inset: 0, borderRadius: 14 }} />
      {m.kind === 'clip' && (
        <View
          style={{
            position: 'absolute',
            inset: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 50,
              height: 50,
              borderRadius: 25,
              backgroundColor: 'rgba(255,253,246,0.9)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="play" size={22} color={colors.ink} />
          </View>
        </View>
      )}
    </View>
  ) : null;
  return (
    <Animated.View
      style={[
        {
          alignItems: m.mine ? 'flex-end' : 'flex-start',
          marginVertical: 3,
          borderRadius: 14,
        },
        glowStyle,
      ]}
    >
      {showName && (
        <Text
          style={{
            fontFamily: fonts.bodyBold,
            fontSize: 13,
            color: colors.ink,
            marginLeft: 10,
            marginBottom: 3,
          }}
        >
          {m.user ? `@${m.user}` : m.from}
        </Text>
      )}
      {m.reply && <ReplyQuote mine={m.mine} reply={m.reply} fallback={title} onPress={() => onJump(m.reply!)} />}
      <Press
        onPress={opensInViewer(m) ? onClip : undefined}
        onLongPress={m.mine ? undefined : onReact}
        delayLongPress={350}
        accessibilityRole={opensInViewer(m) ? 'button' : undefined}
        accessibilityLabel={opensInViewer(m) ? t(m.kind === 'clip' ? 'ig.chat.viewReelBy' : 'ig.chat.viewPostBy', { name: m.author ?? t('ig.someone') }) : undefined}
        accessibilityHint={m.mine ? undefined : t('ig.chat.holdToReact')}
        style={{
          maxWidth: '82%',
          backgroundColor: media ? 'transparent' : bg,
          borderRadius: 18,
          borderWidth: media ? 0 : 1,
          borderColor: colors.line,
          paddingHorizontal: media ? 0 : 13,
          paddingVertical: media ? 0 : 8,
          gap: 6,
        }}
      >
        {media}
        {!!m.text && (
          <Text
            style={{
              fontFamily: fonts.body,
              fontSize: 15,
              lineHeight: 21,
              color: shared && !media ? colors.inkSoft : colors.ink,
              ...(media
                ? {
                    backgroundColor: bg,
                    borderRadius: 14,
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderWidth: 1,
                    borderColor: colors.line,
                  }
                : null),
            }}
          >
            {m.text}
          </Text>
        )}
      </Press>
      {reactions.length > 0 && (
        // como en Instagram: la pastilla pisa el borde de abajo del mensaje o del reel
        <View
          style={{
            marginTop: -10,
            marginHorizontal: 10,
            zIndex: 1,
            flexDirection: 'row',
            gap: 2,
            paddingHorizontal: 6,
            paddingVertical: 1,
            borderRadius: 12,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.line,
          }}
        >
          <Text style={{ fontSize: 15 }}>{reactions.join(' ')}</Text>
        </View>
      )}
    </Animated.View>
  );
}

/** Un chat de Instagram adentro de rem, sin notificaciones */
export default function IgChat() {
  const insets = useSafeAreaInsets();
  const ig = useIg();
  const ready = useIgReady();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  // lo guardado se muestra desde el primer cuadro (sin pasar por "cargando")
  const [cached] = useState(() => (id ? cachedThread(id) : undefined));
  const detail = useIgStore((s) => s.threads[id]) ?? cached;
  const updating = useIgStore((s) => !!s.busy[`thread:${id}`]);
  const loadingOlder = useIgStore((s) => !!s.busy[`older:${id}`]);
  // hasta dónde lo habías visto antes de abrirlo ahora (para "reels nuevos"); sin historial no hay "nuevos"
  const [seenBefore] = useState(() => (id ? (getThreadSeen()[id] ?? Infinity) : Infinity));
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  // el mensaje elegido para responder (deslizándolo, IG-22)
  const [replying, setReplying] = useState<IgMessage | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // reintento de saltar a una cita que todavía no se midió (como mucho 3 veces)
  const jumpRetry = useRef<{ timer: ReturnType<typeof setTimeout> | null; tries: number }>({ timer: null, tries: 0 });
  const listRef = useRef<FlatList<IgTimelineRow>>(null);
  const inputRef = useRef<TextInput>(null);
  const [error, setError] = useState<string | null>(null);
  const reactions = useReactions();
  // el teclado empuja la lista y la caja juntas, al ritmo de su animación (con edge-to-edge el KeyboardAvoidingView
  // dejaba un hueco del alto de la barra de navegación entre la caja y el teclado)
  const keyboard = useAnimatedKeyboard();
  const composerPad = useAnimatedStyle(() => ({
    paddingBottom: Math.max(keyboard.height.value, insets.bottom) + 8,
  }));

  const refresh = useCallback(() => {
    if (!id) return;
    loadThread(ig, id).then(
      () => setError(null),
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [ig, id]);

  // al abrirlo (y cuando la página escondida está lista) y cada tanto mientras lo mirás
  const readyRef = useRef(ready);
  readyRef.current = ready;
  useEffect(() => {
    if (ready) refresh();
  }, [ready, refresh]);
  useFocusEffect(
    useCallback(() => {
      // de este chat no llegan avisos mientras lo mirás
      setOpenChat(id ?? null);
      const poll = setInterval(() => readyRef.current && AppState.currentState === 'active' && refresh(), POLL_MS);
      return () => {
        clearInterval(poll);
        setOpenChat(null);
      };
    }, [refresh, id]),
  );

  // mientras está en pantalla el chat no sale de memoria; al cerrarlo queda solo lo más nuevo
  useEffect(() => (id ? holdThread(id) : undefined), [id]);

  // lo que se ve queda como visto en rem (Instagram no se entera)
  const newest = detail?.messages[detail.messages.length - 1]?.at ?? 0;
  useEffect(() => {
    if (id && newest) markThreadSeen(id, newest);
  }, [id, newest]);

  // la lista va invertida: arranca abajo de todo, en lo más reciente
  const rows = useMemo(() => (detail ? timeline(detail).reverse() : []), [detail]);
  const clips = useMemo(() => detail?.messages.filter(opensInViewer) ?? [], [detail]);
  const title = detail?.title || name || 'chat';
  const fresh = useMemo(() => clips.filter((m) => !m.mine && m.at > seenBefore), [clips, seenBefore]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    const reply = replying ? replyTo(replying) : null;
    const item: Pending = { key: Date.now(), body, reply };
    setText('');
    setReplying(null);
    setPending((p) => [...p, item]);
    try {
      await sendMessage(ig, id, body, reply?.id ?? null);
    } catch (e) {
      setPending((p) => p.filter((x) => x !== item));
      setText(body);
      // la respuesta queda elegida para reintentar
      if (reply) setReplying((now) => now ?? detail?.messages.find((m) => m.id === reply.id) ?? null);
      return notify(t('ig.notSent'), e instanceof Error ? e.message : String(e));
    }
    // ya se mandó: si la relectura falla, el mensaje queda igual (no se ofrece mandarlo de nuevo)
    await loadThread(ig, id).catch(() => {});
    setPending((p) => p.filter((x) => x !== item));
  };

  /** Deslizar un mensaje lo elige como respuesta y abre el teclado */
  const chooseReply = useCallback((m: IgMessage) => {
    setReplying(m);
    inputRef.current?.focus();
  }, []);

  /** Tocar una cita: salta al mensaje respondido (si está cargado) y lo ilumina un momento */
  const jumpTo = (r: IgReply) => {
    const index = rows.findIndex((row) => row.kind === 'msg' && row.m.id === r.id);
    if (index < 0) return toast(t('ig.reply.notLoaded'));
    if (jumpRetry.current.timer) clearTimeout(jumpRetry.current.timer);
    jumpRetry.current = { timer: null, tries: 0 };
    listRef.current?.scrollToIndex({
      index,
      viewPosition: 0.5,
      animated: true,
    });
    setFlashId(r.id);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashId(null), 1500);
  };
  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
      if (jumpRetry.current.timer) clearTimeout(jumpRetry.current.timer);
    },
    [],
  );

  /** Abre el visor con todos los reels y posts del chat (del más viejo al más nuevo), empezando por `m` */
  const openClip = (m: IgMessage) => {
    const items: ViewerItem[] = clips.map((x) => ({
      key: x.id,
      code: x.code,
      pk: x.code ? shortcodeToPk(x.code) : null,
      video: null,
      image: x.media,
      author: x.author,
      from: x.mine ? null : x.user ? `@${x.user}` : x.from,
      threadId: id,
      messageId: x.id,
      at: x.at,
    }));
    useViewerStore.setState({ items });
    safePush({
      pathname: '/reel',
      params: { start: String(Math.max(0, clips.indexOf(m))) },
    });
  };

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
            {title}
          </Title>
          {!!detail?.handle && <Muted style={{ fontSize: 12 }}>@{detail.handle}</Muted>}
        </View>
        {fresh.length > 0 && (
          // los reels que te mandaron desde la última vez, en orden, desde el primero
          <Press
            onPress={() => openClip(fresh[0])}
            accessibilityRole="button"
            accessibilityLabel={t('ig.chat.viewNewReels', {
              count: fresh.length,
            })}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              backgroundColor: colors.blush,
              borderRadius: 14,
              paddingHorizontal: 10,
              paddingVertical: 6,
            }}
          >
            <Icon name="play" size={14} color={colors.ink} />
            <Text
              style={{
                fontFamily: fonts.bodyBold,
                fontSize: 13,
                color: colors.ink,
              }}
            >
              {t('ig.chat.newCount', { count: fresh.length })}
            </Text>
          </Press>
        )}
        {updating && detail && <ActivityIndicator color={colors.rose} style={{ marginHorizontal: 8 }} />}
      </View>

      {rows.length === 0 ? (
        // fuera de la lista invertida (adentro se vería dado vuelta)
        <View style={{ flex: 1 }}>
          {error ? (
            <Muted
              style={{
                color: colors.clayInk,
                textAlign: 'center',
                marginTop: 30,
                paddingHorizontal: 20,
              }}
            >
              {error}
            </Muted>
          ) : detail && !updating ? (
            <Muted style={{ textAlign: 'center', marginTop: 30 }}>{t('ig.chat.empty')}</Muted>
          ) : (
            <ChatLoading />
          )}
        </View>
      ) : (
        <FlatList
          inverted
          ref={listRef}
          data={rows}
          keyExtractor={(r) => r.key}
          // una cita puede saltar a un mensaje que todavía no se midió: se acerca y se reintenta
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            listRef.current?.scrollToOffset({
              offset: index * averageItemLength,
              animated: true,
            });
            const retry = jumpRetry.current;
            if (retry.timer) clearTimeout(retry.timer);
            if (retry.tries >= 3) return;
            retry.tries++;
            retry.timer = setTimeout(() => {
              retry.timer = null;
              if (index < rows.length)
                listRef.current?.scrollToIndex({
                  index,
                  viewPosition: 0.5,
                  animated: true,
                });
            }, 300);
          }}
          // la lista invertida de un chat largo: menos filas armadas fuera de la pantalla
          windowSize={7}
          maxToRenderPerBatch={10}
          initialNumToRender={15}
          contentContainerStyle={{ padding: 14, paddingBottom: 10 }}
          // arriba de todo (en la lista invertida, el final) se traen los mensajes anteriores
          onEndReached={() => detail?.older && loadOlder(ig, id).catch(() => {})}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            loadingOlder ? (
              <ActivityIndicator color={colors.rose} style={{ marginVertical: 12 }} />
            ) : !detail?.older ? (
              <Muted
                style={{
                  textAlign: 'center',
                  marginVertical: 12,
                  fontSize: 12,
                }}
              >
                {t('ig.chat.start')}
              </Muted>
            ) : null
          }
          // en la lista invertida el encabezado queda abajo de todo, debajo del último mensaje
          ListHeaderComponent={
            <>
              {pending.map((p) => (
                <View
                  key={p.key}
                  style={{
                    alignItems: 'flex-end',
                    marginVertical: 3,
                    opacity: 0.6,
                  }}
                >
                  {p.reply && <ReplyQuote mine reply={p.reply} fallback={title} />}
                  <View
                    style={{
                      maxWidth: '82%',
                      backgroundColor: colors.blush,
                      borderRadius: 18,
                      paddingHorizontal: 13,
                      paddingVertical: 8,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: fonts.body,
                        fontSize: 15,
                        color: colors.ink,
                      }}
                    >
                      {p.body}
                    </Text>
                  </View>
                  <Muted style={{ fontSize: 11 }}>{t('ig.chat.sending')}</Muted>
                </View>
              ))}
            </>
          }
          renderItem={({ item }) =>
            item.kind === 'stamp' ? (
              <View style={{ alignItems: 'center', marginVertical: 10 }}>
                <Text
                  style={{
                    fontFamily: fonts.bodySemi,
                    fontSize: 13,
                    color: colors.inkSoft,
                    backgroundColor: colors.paperDeep,
                    borderRadius: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 3,
                    overflow: 'hidden',
                  }}
                >
                  {item.t}
                </Text>
              </View>
            ) : (
              <SwipeToReply onReply={() => item.m.kind !== 'info' && detail?.canSend !== false && chooseReply(item.m)}>
                <Bubble
                  m={item.m}
                  showName={item.showName}
                  reactions={bubbleReactions(item.m.reactions, reactions[item.m.id])}
                  title={title}
                  flash={flashId === item.m.id}
                  onClip={() => openClip(item.m)}
                  onReact={() => reactWithPicker(ig, id, item.m.id, item.m.user ? `@${item.m.user}` : item.m.from)}
                  onJump={jumpTo}
                />
              </SwipeToReply>
            )
          }
        />
      )}

      <Animated.View
        style={[
          {
            paddingHorizontal: 12,
            paddingTop: 8,
            borderTopWidth: 1,
            borderTopColor: colors.line,
            backgroundColor: colors.paper,
          },
          composerPad,
        ]}
      >
        {replying && (
          // "respondiendo a Ana: …" arriba de la caja, con ✕ para cancelar
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingLeft: 12,
              paddingBottom: 6,
            }}
          >
            <View
              style={{
                width: 3,
                alignSelf: 'stretch',
                borderRadius: 2,
                backgroundColor: replying.mine ? colors.blushDeep : colors.sageLine,
              }}
            />
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  fontSize: 12.5,
                  color: colors.inkSoft,
                }}
              >
                {replying.mine ? t('ig.reply.replyingToYou') : t('ig.reply.replyingTo', { name: replying.from || title })}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: fonts.body,
                  fontSize: 13,
                  color: colors.inkFaint,
                }}
              >
                {replySnippet(replyTo(replying))}
              </Text>
            </View>
            <IconButton name="close" label={t('ig.reply.cancel')} color={colors.inkSoft} onPress={() => setReplying(null)} />
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
          {/* la misma caja que el buscador de chats de la tab */}
          <Field
            ref={inputRef}
            bare
            multiline
            value={text}
            onChangeText={setText}
            placeholder={detail && !detail.canSend ? t('ig.chat.cantWrite') : t('ig.chat.placeholder')}
            editable={!detail || detail.canSend}
            style={{
              flex: 1,
              backgroundColor: colors.paperDeep,
              borderRadius: 20,
              paddingHorizontal: 15,
              paddingTop: 10,
              paddingBottom: 10,
              minHeight: 42,
              maxHeight: 21 * 5 + 20,
              fontSize: 15,
              lineHeight: 21,
              textAlignVertical: 'center',
            }}
          />
          <IconButton name="send" label={t('ig.chat.send')} color={text.trim() ? colors.rose : colors.inkFaint} onPress={send} />
        </View>
      </Animated.View>
    </View>
  );
}
