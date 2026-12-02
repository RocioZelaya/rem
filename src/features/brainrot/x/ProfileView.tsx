import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Linking, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton } from '@/components/Button';
import { Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { useXPauseWhileFocused } from '../useXBudget';
import { sameHandle } from './account';
import { openCompose } from './ComposeSheet';
import { openXUser } from './nav';
import { appendEntries, forStore, retweetLabel, type ProfileEntry } from './profile';
import { enrichTweets, toggleTweet, translateTweets, useXStore } from './store';
import { formatCount } from './syndication';
import type { XProfile } from './timeline';
import { TweetCard } from './TweetCard';
import { openQuoted, openTweetSheet } from './TweetSheet';
import { useX, type XError, type XProfileMore } from './XBridge';
import type { Tweet } from './types';

function Count({ n, label }: { n: number; label: string }) {
  return (
    <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.inkSoft }}>
      <Text style={{ fontFamily: fonts.bodyBold, color: colors.ink }}>{formatCount(n) || '0'}</Text> {label}
    </Text>
  );
}

/** Lo que se sabe del perfil antes de que X conteste (tu cuenta guardada, o el @ que se tocó) */
export interface ProfileHint {
  name?: string | null;
  avatar?: string | null;
}

/** Portada, foto, nombre, @, bio, ubicación, link y contadores */
function ProfileHeader({ handle, user, hint, mine }: { handle: string; user: XProfile | null; hint?: ProfileHint; mine: boolean }) {
  const avatar = user?.avatar ?? hint?.avatar ?? null;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ height: 130, marginHorizontal: -16, backgroundColor: colors.sageWash }}>
        {user?.banner && <Image source={{ uri: user.banner }} contentFit="cover" style={{ position: 'absolute', inset: 0 }} />}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -46 }}>
        <View style={{ padding: 3, borderRadius: 50, backgroundColor: colors.paper }}>
          {avatar ? (
            <Image source={{ uri: avatar }} style={{ width: 86, height: 86, borderRadius: 43, backgroundColor: colors.paperDeep }} />
          ) : (
            <View style={{ width: 86, height: 86, borderRadius: 43, backgroundColor: colors.blush }} />
          )}
        </View>
        {mine && <Button label={t('x.tweetVerb')} icon="plus" tone="soft" onPress={openCompose} />}
      </View>
      <View style={{ gap: 2 }}>
        <Text style={{ fontFamily: fonts.title, fontSize: 22, color: colors.ink }}>{user?.name || hint?.name || handle}</Text>
        <Muted>@{user?.handle || handle}</Muted>
      </View>
      {!!user?.bio && <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.ink }}>{user.bio}</Text>}
      {(!!user?.location || !!user?.url) && (
        <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.inkSoft }}>
          {user?.location}
          {user?.location && user?.url ? ' · ' : ''}
          {user?.url && (
            <Text style={{ color: colors.moss }} onPress={() => Linking.openURL(user.url!)}>
              {user.url.replace(/^https?:\/\/(www\.)?/, '')}
            </Text>
          )}
        </Text>
      )}
      {user && (
        <View style={{ flexDirection: 'row', gap: 16 }}>
          <Count n={user.following} label={t('x.profile.following')} />
          <Count n={user.followers} label={t('x.profile.followers')} />
          <Count n={user.posts} label={t('x.profile.posts')} />
        </View>
      )}
    </View>
  );
}

/**
 * Perfil de X (el tuyo, X-11, o el de otra persona, X-19): datos de la cuenta y todos sus tweets
 * y retweets juntos, el fijado primero, cargando más al llegar abajo. Tocar un tweet abre el hilo.
 * Mirar perfiles no cuenta para el tope de la hora: el reloj de la visita se para mientras se ve.
 */
export function ProfileView({ handle, mine = false, hint }: { handle: string; mine?: boolean; hint?: ProfileHint }) {
  const insets = useSafeAreaInsets();
  const api = useX();
  const tweets = useXStore((s) => s.tweets);
  const [user, setUser] = useState<XProfile | null>(null);
  const [entries, setEntries] = useState<ProfileEntry[] | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [more, setMore] = useState<XProfileMore | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  useXPauseWhileFocused();

  const keep = useCallback(
    (list: Tweet[]) => {
      const { tweets: known, upsert } = useXStore.getState();
      list.forEach((t) => upsert(forStore(t, known[t.id])));
      enrichTweets(list.filter((t) => !t.enriched).map((t) => t.id));
      translateTweets(api, list);
    },
    [api],
  );

  useEffect(() => {
    alive.current = true;
    setUser(null);
    setEntries(null);
    setError(null);
    setMore(null);
    api
      .profile(handle)
      .then((r) => {
        if (!alive.current) return;
        if (!r.user && !r.tweets.length) {
          setError(mine ? t('x.profile.readMineFailed') : t('x.profile.notFound', { handle }));
          return;
        }
        setUser(r.user);
        keep(r.tweets);
        setEntries(appendEntries([], r.tweets));
        setPinnedId(r.pinnedId);
        setMore(r.more);
      })
      .catch((e: XError) => {
        if (alive.current) setError(e.code === 'login' ? t('x.sessionClosed') : mine ? t('x.profile.readMineFailed') : t('x.profile.readFailed'));
      });
    return () => {
      alive.current = false;
    };
  }, [api, handle, mine, keep]);

  const loadMore = useCallback(() => {
    if (!more || loadingMore) return;
    setLoadingMore(true);
    setMoreError(false);
    api
      .profileMore(handle, more)
      .then((page) => {
        if (!alive.current) return;
        keep(page.tweets);
        setEntries((prev) => appendEntries(prev ?? [], page.tweets));
        setMore(page.more);
      })
      .catch(() => alive.current && setMoreError(true))
      .finally(() => alive.current && setLoadingMore(false));
  }, [api, handle, more, loadingMore, keep]);

  const owner = { handle: user?.handle || handle, name: user?.name || hint?.name };
  const list = (entries ?? []).filter((e) => tweets[e.id]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper }}>
      <FlatList
        data={list}
        keyExtractor={(e) => e.id}
        removeClippedSubviews={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 30, gap: 12 }}
        onEndReached={moreError ? undefined : loadMore}
        onEndReachedThreshold={1.5}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 12 }}>
            <ProfileHeader handle={handle} user={user} hint={hint} mine={mine} />
            {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
            {!entries && !error && <ActivityIndicator color={colors.moss} style={{ marginTop: 20 }} />}
          </View>
        }
        ListEmptyComponent={entries ? <Muted style={{ textAlign: 'center' }}>{mine ? t('x.profile.emptyMine') : t('x.profile.empty')}</Muted> : null}
        ListFooterComponent={
          loadingMore ? (
            <ActivityIndicator color={colors.moss} style={{ marginVertical: 12 }} />
          ) : moreError ? (
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Muted style={{ color: colors.clayInk }}>{t('x.profile.moreFailed')}</Muted>
              <Button label={t('common.retry')} tone="soft" onPress={loadMore} />
            </View>
          ) : null
        }
        renderItem={({ item }) => {
          const tw = tweets[item.id];
          return (
            <View style={{ gap: 4 }}>
              {item.id === pinnedId && <Muted style={{ fontSize: 12, color: colors.moss }}>{t('x.profile.pinned')}</Muted>}
              <TweetCard
                tweet={tw}
                social={retweetLabel(item, owner, mine)}
                onOpen={() => openTweetSheet(item.id)}
                onToggle={(a) => toggleTweet(api, tw, a)}
                onOpenQuote={openQuoted}
                // tocar al dueño del perfil no abre otra vez el mismo
                onOpenAuthor={(h, who) => !sameHandle(h, owner.handle) && openXUser(h, who)}
              />
            </View>
          );
        }}
      />
      <View style={{ position: 'absolute', top: insets.top + 6, left: 8 }}>
        <View style={{ borderRadius: 22, backgroundColor: 'rgba(251,247,236,0.85)' }}>
          <IconButton name="back" label={t('common.Back')} onPress={() => router.back()} />
        </View>
      </View>
    </View>
  );
}
