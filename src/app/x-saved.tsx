import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/Button';
import { useXPauseWhileFocused } from '@/features/brainrot/useXBudget';
import { Muted, Title } from '@/components/Text';
import { enrichTweets, toggleTweet, translateTweets, useXStore } from '@/features/brainrot/x/store';
import { TweetCard } from '@/features/brainrot/x/TweetCard';
import { openQuoted, openTweetSheet } from '@/features/brainrot/x/TweetSheet';
import { useX, type XError } from '@/features/brainrot/x/XBridge';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';

/** Tus guardados de X (los mismos de la app). No cuentan para el tope por hora: los elegiste vos */
export default function XSavedScreen() {
  const insets = useSafeAreaInsets();
  const api = useX();
  const tweets = useXStore((s) => s.tweets);
  const [ids, setIds] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // guardados no cuenta (X-14): el reloj de la visita se para mientras se ve
  useXPauseWhileFocused();

  useEffect(() => {
    let alive = true;
    api
      .bookmarks()
      .then((list) => {
        if (!alive) return;
        list.forEach((t) => useXStore.getState().upsert(t));
        setIds(list.map((t) => t.id));
        enrichTweets(list.filter((t) => !t.enriched).map((t) => t.id));
        translateTweets(api, list);
      })
      .catch((e: XError) => alive && setError(e.code === 'login' ? t('x.sessionClosed') : t('x.saved.failed')));
    return () => {
      alive = false;
    };
  }, [api]);

  // al sacar uno de guardados desaparece de la lista
  const list = (ids ?? []).map((id) => tweets[id]).filter((t) => t && t.bookmarked !== false);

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
        <Title style={{ fontSize: 18, flex: 1 }}>{t('x.savedTitle')}</Title>
      </View>
      <FlatList
        data={list}
        keyExtractor={(t) => t.id}
        removeClippedSubviews={false}
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30, gap: 12 }}
        ListHeaderComponent={error ? <Muted style={{ color: colors.clayInk }}>{error}</Muted> : null}
        ListEmptyComponent={
          !ids && !error ? (
            <ActivityIndicator color={colors.moss} style={{ marginTop: 30 }} />
          ) : ids ? (
            <Muted style={{ textAlign: 'center', marginTop: 30 }}>{t('x.saved.empty')}</Muted>
          ) : null
        }
        renderItem={({ item }) => (
          <TweetCard tweet={item} onOpen={() => openTweetSheet(item.id)} onToggle={(a) => toggleTweet(api, item, a)} onOpenQuote={openQuoted} />
        )}
      />
    </View>
  );
}
