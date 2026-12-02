import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Pressable, RefreshControl, Text, View, type ViewToken } from 'react-native';
import { Image } from 'expo-image';
import { Button, IconButton } from '@/components/Button';
import { PaperCard } from '@/components/PaperCard';
import { Label, Muted, Title } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts, TAB_BAR_SPACE } from '@/theme/tokens';
import { mmss, useXBudget, xLocked, xPauseHeld } from '../useXBudget';
import { sameHandle, useXAccount } from './account';
import { cachedFeed, enrichTweets, FEED_FRESH_MS, fetchFeed, hydrateTranslations, toggleTweet, translateTweets, useXStore } from './store';
import { TweetCard } from './TweetCard';
import { openCompose } from './ComposeSheet';
import { openQuoted, openTweetSheet } from './TweetSheet';
import { getXLastError, reasonText, type XReason } from './errors';
import { flushSeen, markSeen } from './seen';
import { useX, type XApi, type XError } from './XBridge';
import type { Tweet } from './types';
import { useTabTop } from '@/lib/useTabTop';
import { safePush } from '@/lib/nav';

type Status = 'idle' | 'loading' | 'ready' | 'login' | 'error' | 'wrong-account';

/**
 * Una tarjeta del feed. Lee su tweet del store y está memorizada: así el reloj de la visita
 * (cada 1 s) y los datos públicos que van llegando no redibujan todas las tarjetas.
 */
const FeedItem = memo(function FeedItem({ id, api }: { id: string; api: XApi }) {
  const tweet = useXStore((s) => s.tweets[id]);
  if (!tweet) return null;
  return <TweetCard tweet={tweet} onOpen={() => openTweetSheet(id)} onToggle={(a) => toggleTweet(api, tweet, a)} onOpenQuote={openQuoted} />;
});

/** Feed de X embebido: tarjetas de rem, con racionamiento por hora */
export function XFeed() {
  const api = useX();
  const budget = useXBudget();
  const account = useXAccount();
  const loggedIn = !!account;
  const [sessionHandle, setSessionHandle] = useState<string | null>(null);
  const feed = useXStore((s) => s.feed);
  const tweets = useXStore((s) => s.tweets);
  const setFeed = useXStore((s) => s.setFeed);
  const [status, setStatus] = useState<Status>(feed.length ? 'ready' : 'idle');
  /** por qué falló la última lectura (X-20) */
  const [reason, setReason] = useState<XReason | null>(null);
  // Mientras se lee el inicio nuevo, se muestra el de la última vez
  useEffect(() => {
    hydrateTranslations();
    if (useXStore.getState().feed.length === 0) {
      const old = cachedFeed();
      if (old.length) useXStore.setState((s) => ({ tweets: { ...Object.fromEntries(old.map((t) => [t.id, t])), ...s.tweets }, feed: old.map((t) => t.id) }));
    }
  }, []);
  const viewed = useRef(new Set<string>());
  // cada visita cuenta desde cero (si no, la de la hora siguiente arrancaba con los vistos de antes y se bloqueaba enseguida)
  useEffect(() => {
    if (budget.state.status !== 'active') viewed.current.clear();
  }, [budget.state.status]);
  // la ruedita de deslizar para recargar (X-16); "actualizar" del pie sigue mostrando la carga de siempre
  const [pulling, setPulling] = useState(false);
  const listRef = useRef<FlatList<Tweet>>(null);
  const toTop = useCallback(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), []);
  useTabTop(toTop);

  const load = useCallback(async () => {
    if (budget.state.status === 'locked') return;
    if (budget.state.status === 'idle') budget.start();
    setStatus('loading');
    try {
      const { tweets: list, me } = await fetchFeed(api, Math.max(5, budget.remaining));
      // La sesión de la WebView tiene que ser la cuenta que la usuaria confirmó
      if (me?.handle && account && !sameHandle(me.handle, account.handle)) {
        setSessionHandle(me.handle);
        setStatus('wrong-account');
        return;
      }
      if (!list.length) {
        // X no devolvió nada: si es por la sesión, lo dice el error; si no, se avisa sin pisar el feed guardado
        setReason(getXLastError()?.reason ?? 'empty');
        setStatus('error');
        return;
      }
      setFeed(list);
      setStatus('ready');
      enrichTweets(list.map((t) => t.id));
      translateTweets(api, list);
    } catch (e) {
      setReason((e as XError).reason ?? null);
      setStatus((e as XError).code === 'login' ? 'login' : 'error');
    }
  }, [api, budget, setFeed, account]);

  // el foco lee los valores de ahora (con los de cuando se montó, después del bloqueo no volvía a cargar)
  const live = useRef({ budget, status, load });
  live.current = { budget, status, load };
  useFocusEffect(
    useCallback(() => {
      const { budget: b, status: st, load: reload } = live.current;
      if (!loggedIn || xLocked()) return;
      // Si ya se leyó hace poco (por ejemplo al abrir la app), se muestra eso sin volver a pedirlo;
      // la visita de la hora empieza igual, porque se están mirando tweets
      const { fetchedAt, inflight } = useXStore.getState();
      if (Date.now() - fetchedAt < FEED_FRESH_MS && !inflight) {
        b.start();
        setStatus('ready');
      } else if (st !== 'loading') reload();
    }, [loggedIn]),
  );

  // volver a rem con el feed a la vista: si ya tiene más de 10 min, se lee el inicio nuevo solo (sin tocar "actualizar")
  useFocusEffect(
    useCallback(() => {
      const sub = AppState.addEventListener('change', (s) => {
        // los tweets vistos (X-21) se guardan antes de que Android pueda cerrar la app
        if (s !== 'active') flushSeen();
        if (s !== 'active' || !loggedIn || xLocked()) return;
        const { fetchedAt, inflight } = useXStore.getState();
        if (Date.now() - fetchedAt >= FEED_FRESH_MS && !inflight && live.current.status !== 'loading') live.current.load();
      });
      return () => sub.remove();
    }, [loggedIn]),
  );

  // al irte (otra tab, otra pantalla) el video que sonaba se para y se guardan los vistos (X-21)
  useFocusEffect(
    useCallback(
      () => () => {
        useXStore.getState().setPlaying(null);
        flushSeen();
      },
      [],
    ),
  );

  // si cambiás qué idiomas se traducen, lo que estás viendo se traduce enseguida
  const noTranslate = useXStore((s) => s.noTranslate);
  const firstLangs = useRef(noTranslate);
  useEffect(() => {
    // al abrir no hace falta: la lectura del feed ya traduce
    if (noTranslate === firstLangs.current || xLocked()) return;
    const { feed: ids, tweets: all } = useXStore.getState();
    const list = ids.map((id) => all[id]).filter(Boolean);
    if (list.length) translateTweets(api, list);
  }, [noTranslate, api]);

  // Cada tarjeta que aparece en pantalla cuenta como un tweet leído (y si la hora se liberó mirando, empieza otra visita)
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const b = live.current.budget;
    // con un hilo o un perfil abierto encima, lo que asoma del feed no cuenta
    if (b.paused || xPauseHeld()) return;
    if (b.state.status === 'idle' && viewableItems.length) b.start();
    viewableItems.forEach((v) => viewed.current.add(String(v.key)));
    b.seen(viewed.current.size);
    // y queda anotado para no volver a traerlo al recargar (X-21); no cambia el tope de la hora
    markSeen(viewableItems.map((v) => String(v.key)));
  }).current;

  if (!loggedIn || status === 'login') {
    return (
      <PaperCard id="x-login" paper="pinned">
        <Title>{loggedIn ? t('x.feed.loginClosed') : t('x.feed.connect')}</Title>
        <Muted style={{ marginTop: 6 }}>{t('x.feed.loginHelp')}</Muted>
        <Button label={t('x.feed.login')} onPress={() => safePush('/x-login')} style={{ marginTop: 12 }} />
      </PaperCard>
    );
  }

  if (status === 'wrong-account') {
    return (
      <PaperCard id="x-wrong" paper="pinned">
        <Title>{t('x.feed.wrongTitle')}</Title>
        <Muted style={{ marginTop: 6 }}>{t('x.feed.wrongBody', { session: sessionHandle ?? '', account: account?.handle ?? '' })}</Muted>
        <Button label={t('x.feed.wrongButton')} onPress={() => safePush('/x-login?logout=1&relogin=1')} style={{ marginTop: 12 }} />
      </PaperCard>
    );
  }

  if (budget.state.status === 'locked') {
    return (
      <PaperCard id="x-locked" paper="ruled">
        <Label>{t('x.feed.nextVisit')}</Label>
        <Text style={{ fontFamily: fonts.title, fontSize: 40, color: colors.clayInk, marginTop: 4 }}>{mmss(budget.secondsLeft)}</Text>
        <Muted>{t('x.feed.doneForHour')}</Muted>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
          <Button label={t('x.feed.myProfile')} tone="soft" style={{ flex: 1 }} onPress={() => safePush('/x-profile')} />
          <Button label={t('x.tweetVerb')} icon="plus" tone="soft" style={{ flex: 1 }} onPress={openCompose} />
        </View>
        <Button label={t('x.savedTitle')} icon="bookmark" tone="soft" style={{ marginTop: 8 }} onPress={() => safePush('/x-saved')} />
      </PaperCard>
    );
  }

  const visible = feed
    .map((id) => tweets[id])
    .filter(Boolean)
    .slice(0, budget.config.tweetsPerSession);

  return (
    <FlatList
      ref={listRef}
      data={visible}
      keyExtractor={(t) => t.id}
      // con el recorte de Android las fotos que vuelven a la pantalla a veces no se redibujan
      removeClippedSubviews={false}
      contentContainerStyle={{ gap: 12, paddingBottom: TAB_BAR_SPACE + 40 }}
      onViewableItemsChanged={onViewable}
      viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
      // deslizar hacia abajo desde arriba lee el inicio nuevo cuando quieras (X-16); con la visita bloqueada no hay lista
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          onRefresh={() => {
            if (xLocked() || live.current.status === 'loading') return;
            setPulling(true);
            live.current.load().finally(() => setPulling(false));
          }}
          colors={[colors.rose]}
        />
      }
      ListHeaderComponent={
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable
              onPress={() => safePush('/x-profile')}
              accessibilityRole="button"
              accessibilityLabel={t('x.feed.viewMyProfile')}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}
            >
              {account?.avatar ? (
                <Image source={{ uri: account.avatar }} style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.paperDeep }} />
              ) : null}
              <Muted>
                <Text style={{ fontFamily: fonts.bodyBold, color: colors.ink }}>@{account?.handle}</Text>
                {t('x.feed.viewProfileSuffix')}
              </Muted>
            </Pressable>
            <IconButton name="bookmark" label={t('x.feed.savedA11y')} onPress={() => safePush('/x-saved')} />
            <Button label={t('x.tweetVerb')} icon="plus" tone="soft" onPress={openCompose} />
          </View>
          {budget.state.status === 'active' && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Muted>{t('x.feed.thisHour', { seen: budget.state.seen, total: budget.config.tweetsPerSession })}</Muted>
              <Muted>{t('x.feed.left', { time: mmss(budget.secondsLeft) })}</Muted>
            </View>
          )}
          {budget.state.status === 'active' && (
            <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.paperDeep }}>
              <View
                style={{
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: colors.clay,
                  width: `${Math.min(100, (budget.state.seen / budget.config.tweetsPerSession) * 100)}%`,
                }}
              />
            </View>
          )}
          {status === 'loading' && (
            <View style={{ alignItems: 'center', paddingVertical: 24, gap: 8 }}>
              <ActivityIndicator color={colors.moss} />
              <Muted>{t('x.feed.loading')}</Muted>
            </View>
          )}
          {status === 'error' && (
            <View style={{ gap: 8, paddingVertical: 12 }}>
              <Muted style={{ color: colors.clayInk }}>{t('x.feed.error')}</Muted>
              {reason && <Muted style={{ fontSize: 13 }}>{t('x.feed.reason', { reason: reasonText(reason) })}</Muted>}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button label={t('common.retry')} onPress={load} style={{ flex: 1 }} />
                <Button label={t('x.openX')} tone="soft" onPress={() => safePush('/x-session')} />
              </View>
            </View>
          )}
        </View>
      }
      renderItem={({ item }) => <FeedItem id={item.id} api={api} />}
      ListFooterComponent={
        status === 'ready' ? (
          <View style={{ gap: 8, paddingTop: 4 }}>
            <Button
              label={t('x.feed.refresh')}
              tone="soft"
              icon="sync"
              onPress={() => {
                toTop();
                load();
              }}
            />
            <Button label={t('x.openX')} tone="soft" onPress={() => safePush('/x-session')} />
          </View>
        ) : null
      }
    />
  );
}
