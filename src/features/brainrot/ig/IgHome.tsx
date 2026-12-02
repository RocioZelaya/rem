import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, FlatList, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { Button, IconButton } from '@/components/Button';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { PaperCard } from '@/components/PaperCard';
import { Press } from '@/components/Press';
import { Muted, Title } from '@/components/Text';
import { useQuery } from '@/db';
import { t } from '@/i18n';
import { useTabTop } from '@/lib/useTabTop';
import { colors, fonts, TAB_BAR_SPACE } from '@/theme/tokens';
import { openStorySheet } from '../StorySheet';
import { hasNewComics, hydrateComics, loadComics, useComics } from './comics';
import { IgError, useIg, useIgReady } from './IgBridge';
import { agoLabel, getStorySeen, getThreadSeen, hydrateInbox, isUnread, loadInbox, loadStories, unseenReels, useIgStore, type IgThread } from './inbox';
import { useIgWeb } from './session';
import { openPostSheet } from './PostSheet';
import { hydrateProfile, loadMine, loadProfile, useIgProfile } from './profile';
import { openStoryPeople } from './StoryPeopleSheet';
import { safePush } from '@/lib/nav';

/** Se vuelve a leer la bandeja si pasó más que esto (al volver a la lista) */
const STALE_MS = 20 * 1000;
/** Mientras la lista está a la vista, se relee cada tanto */
const POLL_MS = 60 * 1000;
const STORIES_STALE_MS = 5 * 60 * 1000;
/** Después de un intento (aunque falle) se espera esto antes de reintentar solo */
const RETRY_MS = 60 * 1000;

function Avatar({ uri, name, size, id }: { uri: string | null; name: string; size: number; id: string }) {
  // la dirección de la foto cambia en cada lectura (viene firmada): se recicla por persona, no por dirección
  if (uri) return <Image source={{ uri }} recyclingKey={id} cachePolicy="memory-disk" style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.paperDeep }} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: fonts.title, color: colors.ink, fontSize: size / 2.6 }}>{(name || '?').charAt(0).toUpperCase()}</Text>
    </View>
  );
}

/** Círculo de la fila de stories (con anillo rosa si hay story) */
function Circle({ children, label, onPress, ring }: { children: ReactNode; label: string; onPress: () => void; ring?: boolean }) {
  return (
    <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ alignItems: 'center', width: 70, gap: 4 }}>
      <View style={{ padding: 2.5, borderRadius: 40, borderWidth: 2, borderColor: ring ? colors.rose : 'transparent' }}>{children}</View>
      <Text numberOfLines={1} style={{ fontFamily: fonts.bodySemi, fontSize: 11, color: colors.inkSoft }}>
        {label}
      </Text>
    </Press>
  );
}

/** Las 3 burbujas que aparecen al mantener apretada tu foto (se elige deslizando y soltando) */
const MENU = [{ key: 'story' }, { key: 'post' }, { key: 'profile' }] as const;
type MenuKey = (typeof MENU)[number]['key'];
const menuLabel = (k: MenuKey) => t(`ig.home.menu.${k}`);
const menuHint = (k: MenuKey) => t(`ig.home.menuHint.${k}`);
const MENU_SIZE = 52;
const MENU_GAP = 10;
/** Dónde empieza la primera burbuja, desde el borde izquierdo de tu círculo */
const MENU_LEFT = 76;
const menuLeft = (i: number) => MENU_LEFT + i * (MENU_SIZE + MENU_GAP);

/** Qué burbuja queda bajo el dedo (x, y relativos a tu círculo); null si ninguna */
export function menuHit(x: number, y: number): number | null {
  if (y < -40 || y > 110) return null;
  for (let i = 0; i < MENU.length; i++) if (x >= menuLeft(i) - MENU_GAP / 2 && x <= menuLeft(i) + MENU_SIZE + MENU_GAP / 2) return i;
  return null;
}

/**
 * Tu círculo en la fila (IG-06): tu foto de perfil y tu @. Tocarlo abre tu story (si tenés) o subir una;
 * mantenerlo apretado muestra subir story · crear post · ver perfil, y se elige deslizando el dedo y soltando.
 */
function MyBubble({ avatar, username, active }: { avatar: string | null; username: string; active: boolean }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const hoverRef = useRef<number | null>(null);

  const go = (k: MenuKey | 'tap') => {
    if (k === 'tap') return active ? safePush({ pathname: '/ig-story', params: { source: 'mine' } }) : openStorySheet();
    if (k === 'story') return openStorySheet();
    if (k === 'post') return openPostSheet();
    safePush('/ig-profile');
  };

  // los gestos llaman a JS; las funciones se leen de una ref para no rearmar el gesto en cada dibujo
  const calls = useRef({ open: () => {}, move: (_x: number, _y: number) => {}, end: (_ok: boolean) => {}, tap: () => {} });
  calls.current = {
    open: () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      hoverRef.current = null;
      setHover(null);
      setOpen(true);
    },
    move: (x, y) => {
      const h = menuHit(x, y);
      if (h === hoverRef.current) return;
      hoverRef.current = h;
      setHover(h);
      if (h !== null) Haptics.selectionAsync();
    },
    end: (ok) => {
      const h = hoverRef.current;
      setOpen(false);
      setHover(null);
      hoverRef.current = null;
      if (ok && h !== null) go(MENU[h].key);
    },
    tap: () => go('tap'),
  };
  const openJS = () => calls.current.open();
  const moveJS = (x: number, y: number) => calls.current.move(x, y);
  const endJS = (ok: boolean) => calls.current.end(ok);
  const tapJS = () => calls.current.tap();

  const gesture = useMemo(() => {
    const hold = Gesture.Pan()
      .activateAfterLongPress(320)
      .onStart(() => runOnJS(openJS)())
      .onUpdate((e) => runOnJS(moveJS)(e.x, e.y))
      .onEnd((_e, ok) => runOnJS(endJS)(ok))
      .onFinalize((_e, ok) => {
        if (!ok) runOnJS(endJS)(false);
      });
    const tap = Gesture.Tap().onEnd((_e, ok) => {
      if (ok) runOnJS(tapJS)();
    });
    return Gesture.Exclusive(hold, tap);
  }, []);

  return (
    <View style={{ zIndex: open ? 10 : 0, elevation: open ? 10 : 0 }}>
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={active ? t('ig.home.yourStory') : menuHint('story')}
          accessibilityHint={t('ig.home.bubbleHint')}
          accessibilityActions={[{ name: 'activate' }, ...MENU.map((m) => ({ name: m.key, label: menuHint(m.key) }))]}
          onAccessibilityAction={(e) => go(e.nativeEvent.actionName === 'activate' ? 'tap' : (e.nativeEvent.actionName as MenuKey))}
          style={{ alignItems: 'center', width: 70, gap: 4 }}
        >
          <View style={{ padding: 2.5, borderRadius: 40, borderWidth: 2, borderColor: active ? colors.rose : 'transparent' }}>
            <Avatar uri={avatar} name={username} size={58} id="me" />
            {!active && (
              <View
                style={{
                  position: 'absolute',
                  right: 0,
                  bottom: 0,
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  backgroundColor: colors.moss,
                  borderWidth: 2,
                  borderColor: colors.paper,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name="plus" size={14} color={colors.card} stroke={2.4} />
              </View>
            )}
          </View>
          <Text numberOfLines={1} style={{ fontFamily: fonts.bodySemi, fontSize: 11, color: colors.inkSoft }}>
            @{username}
          </Text>
        </View>
      </GestureDetector>
      {open && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0 }}>
          {/* tapa los círculos de la fila para que se lean las burbujas */}
          <View style={{ position: 'absolute', left: MENU_LEFT - 8, top: -2, width: menuLeft(MENU.length) - MENU_LEFT + 6, height: 90, borderRadius: 22, backgroundColor: colors.paper }} />
          {MENU.map((m, i) => {
            const on = hover === i;
            return (
              <View key={m.key} style={{ position: 'absolute', left: menuLeft(i), top: 5, width: MENU_SIZE, alignItems: 'center', gap: 4 }}>
                <View
                  style={{
                    width: MENU_SIZE,
                    height: MENU_SIZE,
                    borderRadius: MENU_SIZE / 2,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: on ? colors.rose : colors.card,
                    borderWidth: 1.5,
                    borderColor: on ? colors.rose : colors.line,
                    transform: [{ scale: on ? 1.15 : 1 }],
                    elevation: 4,
                    overflow: 'hidden',
                  }}
                >
                  {m.key === 'profile' && avatar ? (
                    <Image source={{ uri: avatar }} style={{ width: MENU_SIZE - 8, height: MENU_SIZE - 8, borderRadius: (MENU_SIZE - 8) / 2 }} />
                  ) : (
                    <Icon name={m.key === 'post' ? 'camera' : 'plus'} size={22} color={on ? colors.white : colors.ink} />
                  )}
                </View>
                <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, color: on ? colors.roseInk : colors.inkSoft, backgroundColor: colors.paper, paddingHorizontal: 4, borderRadius: 6 }}>
                  {menuLabel(m.key)}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** Fila de stories: la tuya (foto de perfil y tu @) y las de las personas que elegiste */
function StoriesRow() {
  const ig = useIg();
  const account = useIgWeb();
  const profile = useIgProfile((s) => s.profile);
  const mine = useIgProfile((s) => s.mine);
  const stories = useIgStore((s) => s.stories);
  const busy = useIgStore((s) => !!s.busy.stories);
  const seen = useQuery(() => getStorySeen());
  // la que ya viste desaparece hasta que suba una nueva
  const reels = useMemo(() => unseenReels(stories, seen), [stories, seen]);

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 4 }}>
      <MyBubble avatar={profile?.avatar ?? mine?.avatar ?? null} username={profile?.username ?? account?.username ?? ''} active={!!mine?.items.length} />
      {reels.map((r) => (
        <Circle key={r.userId} label={r.username} ring onPress={() => safePush({ pathname: '/ig-story', params: { user: r.userId } })}>
          <Avatar uri={r.avatar} name={r.username} size={58} id={r.userId} />
        </Circle>
      ))}
      {busy && (
        <View style={{ width: 70, alignItems: 'center', justifyContent: 'center', height: 66 }}>
          <ActivityIndicator color={colors.rose} />
        </View>
      )}
      <Circle label={t('ig.home.choose')} onPress={() => openStoryPeople(() => loadStories(ig).catch(() => {}))}>
        <View style={{ width: 58, height: 58, borderRadius: 29, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="sliders" size={20} color={colors.inkSoft} />
        </View>
      </Circle>
    </ScrollView>
  );
}

const ThreadRow = memo(function ThreadRow({ t: th, unread }: { t: IgThread; unread: boolean }) {
  return (
    <Press
      onPress={() => safePush({ pathname: '/ig-chat', params: { id: th.id, name: th.name } })}
      accessibilityRole="button"
      accessibilityLabel={unread ? t('ig.home.chatWithUnread', { name: th.name }) : t('ig.home.chatWith', { name: th.name })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 }}
    >
      <Avatar uri={th.avatar} name={th.name} size={52} id={th.id} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} style={{ fontFamily: unread ? fonts.bodyBold : fonts.bodySemi, fontSize: 15, color: colors.ink }}>
          {th.name}
        </Text>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: unread ? fonts.bodySemi : fonts.body, fontSize: 13, color: unread ? colors.ink : colors.inkSoft }}>
            {th.preview}
          </Text>
          <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.inkFaint }}>· {agoLabel(th.at)}</Text>
        </View>
      </View>
      {unread && <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.rose }} />}
    </Press>
  );
});

/** Tu perfil (una vez) y los cómics (como mucho cada 10 min): para el círculo y el puntito de cómics */
function loadComicsAndProfile(ig: ReturnType<typeof useIg>, force: boolean, profile: boolean) {
  if (force || profile) loadProfile(ig, force).catch(() => {});
  loadComics(ig, force).catch(() => {});
}

/** Entrada a cómics (IG-20), al lado de guardados: un puntito si alguna cuenta subió algo que no viste (sin números) */
function ComicsButton() {
  const fresh = useComics((s) => hasNewComics(s.people, s.posts, s.seen));
  return (
    <View>
      <IconButton name="book" label={fresh ? t('ig.comics.entryNew') : t('ig.comics.entry')} onPress={() => safePush('/ig-comics')} />
      {fresh && <View pointerEvents="none" style={{ position: 'absolute', top: 2, right: 2, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.rose, borderWidth: 1.5, borderColor: colors.paper }} />}
    </View>
  );
}

/** Instagram como un chat tranquilo: tus conversaciones, sin notificaciones, y las stories que elegiste */
export function IgHome() {
  const ig = useIg();
  const ready = useIgReady();
  const account = useIgWeb();
  const inbox = useIgStore((s) => s.inbox);
  const loading = useIgStore((s) => !!s.busy.inbox);
  const seen = useQuery(() => getThreadSeen());
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const listRef = useRef<FlatList<IgThread>>(null);
  useTabTop(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }));

  // `ready` cambia con cada navegación de la página escondida: se lee por ref para no reiniciar el intervalo
  const readyRef = useRef(ready);
  readyRef.current = ready;
  // una relectura que llega con la página escondida recargando no se pierde: se hace apenas vuelve a estar lista
  // (si era un "deslizar para actualizar", se hace forzada)
  const missed = useRef<false | 'normal' | 'force'>(false);
  const refresh = useCallback(
    async (force: boolean) => {
      if (!readyRef.current) {
        if (missed.current !== 'force') missed.current = force ? 'force' : 'normal';
        return;
      }
      missed.current = false;
      const { inboxAt, inboxTriedAt, storiesAt, storiesTriedAt } = useIgStore.getState();
      const now = Date.now();
      // la espera de reintento es solo después de un intento fallido
      const inboxFailed = inboxTriedAt > inboxAt && now - inboxTriedAt < RETRY_MS;
      try {
        if (force || (now - inboxAt > STALE_MS && !inboxFailed)) {
          await loadInbox(ig);
          // el error se borra solo cuando se volvió a leer bien
          setError(null);
        }
        if (force || (now - storiesAt > STORIES_STALE_MS && now - storiesTriedAt > RETRY_MS)) loadStories(ig).catch(() => {});
        const p = useIgProfile.getState();
        if (force || (now - p.mineAt > STORIES_STALE_MS && now - p.mineTriedAt > RETRY_MS)) loadMine(ig).catch(() => {});
        // la foto y el @ de tu círculo (una vez, y al deslizar para actualizar) y los cómics (cada 10 min)
        loadComicsAndProfile(ig, force, !p.profile);
      } catch (e) {
        setError((e as IgError).code === 'login' ? 'login' : e instanceof Error ? e.message : String(e));
      }
    },
    [ig],
  );

  // Al volver a la lista (de un chat, de otra tab o de otra app) y cada minuto mientras la mirás:
  // así un mensaje nuevo aparece sin tener que entrar a cada chat
  useFocusEffect(
    useCallback(() => {
      hydrateInbox();
      hydrateProfile();
      hydrateComics();
      refresh(false);
      const poll = setInterval(() => AppState.currentState === 'active' && refresh(false), POLL_MS);
      const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh(false));
      return () => {
        clearInterval(poll);
        sub.remove();
      };
    }, [refresh]),
  );

  // la primera lectura cuando la página escondida termina de abrir, y la que se perdió mientras recargaba
  // (la primera, una sola vez: si algo falla y la página se recarga, no se reintenta en cada recarga)
  const firstDone = useRef(false);
  useEffect(() => {
    if (!ready) return;
    if (missed.current) refresh(missed.current === 'force');
    else if (!firstDone.current && !useIgStore.getState().inboxAt) {
      firstDone.current = true;
      refresh(false);
    }
  }, [ready, refresh]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? inbox.filter((t) => t.name.toLowerCase().includes(q)) : inbox;
  }, [inbox, query]);

  if (!account || error === 'login') {
    return (
      <PaperCard id="ig-web" paper="pinned">
        <Title>{t('ig.home.loginTitle')}</Title>
        <Muted style={{ marginTop: 6 }}>
          {t('ig.home.loginBody')}
        </Muted>
        <Button label={t('ig.login.title')} onPress={() => safePush('/ig-login')} style={{ marginTop: 12 }} />
      </PaperCard>
    );
  }

  return (
    <FlatList
      ref={listRef}
      data={shown}
      keyExtractor={(t) => t.id}
      renderItem={({ item }) => <ThreadRow t={item} unread={isUnread(item, seen)} />}
      contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE + 40 }}
      // la ruedita solo al deslizar: las relecturas de cada minuto son silenciosas
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          onRefresh={() => {
            setPulling(true);
            refresh(true).finally(() => setPulling(false));
          }}
          colors={[colors.rose]}
        />
      }
      ListHeaderComponent={
        <View style={{ gap: 10, marginBottom: 6 }}>
          <StoriesRow />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ flex: 1 }}>
              <Field bare value={query} onChangeText={setQuery} placeholder={t('ig.home.search')} style={{ backgroundColor: colors.paperDeep, borderRadius: 14, paddingHorizontal: 14, minHeight: 42 }} />
            </View>
            <ComicsButton />
            <IconButton name="bookmark" label={t('ig.home.saved')} onPress={() => safePush('/ig-saved')} />
          </View>
          {!ready && !inbox.length && <Muted>{t('ig.opening')}</Muted>}
          {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
          {loading && !inbox.length && <ActivityIndicator color={colors.rose} />}
        </View>
      }
      ListEmptyComponent={!loading && ready ? <Muted style={{ textAlign: 'center', marginTop: 20 }}>{query ? t('ig.home.noMatch') : t('ig.home.noChats')}</Muted> : null}
    />
  );
}
