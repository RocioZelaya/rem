import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton } from '@/components/Button';
import { Press } from '@/components/Press';
import { Muted, Title } from '@/components/Text';
import { openStorySheet } from '@/features/brainrot/StorySheet';
import { HighlightCircle, openHighlightEditor } from '@/features/brainrot/ig/HighlightSheets';
import { useIg, useIgReady } from '@/features/brainrot/ig/IgBridge';
import { openPostSheet } from '@/features/brainrot/ig/PostSheet';
import { hydrateProfile, loadMine, loadMorePosts, loadProfile, retryProfilePart, useIgProfile, type ProfilePart } from '@/features/brainrot/ig/profile';
import { SavedGrid, useGridLoader } from '@/features/brainrot/ig/SavedGrid';
import { useIgWeb } from '@/features/brainrot/ig/session';
import { formatCount } from '@/features/brainrot/x/syndication';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { safePush } from '@/lib/nav';

function Count({ n, label }: { n: number; label: string }) {
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 17, color: colors.ink }}>{formatCount(n) || '0'}</Text>
      <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.inkSoft }}>{label}</Text>
    </View>
  );
}

/** Una parte del perfil que no se pudo leer: el motivo chiquito y "reintentar" (las demás se ven igual) */
function PartError({ part, text }: { part: ProfilePart; text: string }) {
  const ig = useIg();
  const retrying = useIgProfile((s) => !!s.retrying[part]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Muted style={{ flex: 1, color: colors.clayInk, fontSize: 13 }} numberOfLines={3}>
        {text}
      </Muted>
      {retrying ? (
        <ActivityIndicator size="small" color={colors.rose} />
      ) : (
        <Press onPress={() => retryProfilePart(ig, part)} accessibilityRole="button" hitSlop={10}>
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.roseInk, textDecorationLine: 'underline' }}>{t('common.retry')}</Text>
        </Press>
      )}
    </View>
  );
}

/** Tu perfil de Instagram (IG-17): foto, bio, contadores, destacadas y tus posts */
export default function IgProfile() {
  const insets = useSafeAreaInsets();
  const ig = useIg();
  const ready = useIgReady();
  const account = useIgWeb();
  const profile = useIgProfile((s) => s.profile);
  const highlights = useIgProfile((s) => s.highlights);
  const posts = useIgProfile((s) => s.posts);
  const hasMore = useIgProfile((s) => !!s.postsNext);
  const mine = useIgProfile((s) => s.mine);
  const failed = useIgProfile((s) => s.failed);
  const { loading, error, run } = useGridLoader(async (more) => {
    if (more) return loadMorePosts(ig);
    await Promise.all([loadProfile(ig, true), loadMine(ig).catch(() => null)]);
  });

  useEffect(() => hydrateProfile(), []);
  // se lee una vez cuando Instagram está listo (la página escondida puede recargarse después)
  const loaded = useRef(false);
  useEffect(() => {
    if (!ready || loaded.current) return;
    loaded.current = true;
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const openMine = () => (mine ? safePush({ pathname: '/ig-story', params: { source: 'mine' } }) : openStorySheet());

  const header = (
    <View style={{ gap: 12, paddingHorizontal: 16, paddingBottom: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Press onPress={openMine} accessibilityRole="button" accessibilityLabel={mine ? t('ig.profile.viewYourStory') : t('ig.home.menuHint.story')}>
          <View style={{ padding: 3, borderRadius: 50, borderWidth: 2.5, borderColor: mine ? colors.rose : 'transparent' }}>
            {profile?.avatar ? (
              <Image source={{ uri: profile.avatar }} style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: colors.paperDeep }} />
            ) : (
              <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: colors.blush }} />
            )}
          </View>
        </Press>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <Count n={profile?.posts ?? 0} label={t('ig.profile.posts')} />
          <Count n={profile?.followers ?? 0} label={t('ig.profile.followers')} />
          <Count n={profile?.following ?? 0} label={t('ig.profile.following')} />
        </View>
      </View>
      {!!failed.header && <PartError part="header" text={t('ig.profile.headerFailed', { msg: failed.header })} />}
      <View style={{ gap: 2 }}>
        {!!profile?.name && <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: colors.ink }}>{profile.name}</Text>}
        {!!profile?.bio && <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.ink }}>{profile.bio}</Text>}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label={t('ig.profile.uploadStory')} icon="plus" tone="soft" style={{ flex: 1 }} onPress={openStorySheet} />
        <Button label={t('ig.post.title')} icon="camera" tone="soft" style={{ flex: 1 }} onPress={() => openPostSheet(() => run())} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} style={{ marginHorizontal: -16 }}>
        <View style={{ width: 10 }} />
        {highlights.map((h) => (
          <HighlightCircle
            key={h.id}
            cover={h.cover}
            title={h.title}
            onPress={() => safePush({ pathname: '/ig-story', params: { source: 'highlight', user: h.id } })}
            onLongPress={() => openHighlightEditor(ig, h)}
          />
        ))}
        <HighlightCircle title={t('ig.newShort')} icon="plus" onPress={() => openHighlightEditor(ig)} />
      </ScrollView>
      {!!failed.highlights && <PartError part="highlights" text={t('ig.profile.highlightsFailed', { msg: failed.highlights })} />}
      {!!failed.posts && <PartError part="posts" text={t('ig.profile.postsFailed', { msg: failed.posts })} />}
    </View>
  );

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
        }}
      >
        <IconButton name="back" label={t('common.Back')} onPress={() => router.back()} />
        <Title style={{ fontSize: 18, flex: 1 }}>@{profile?.username ?? account?.username}</Title>
      </View>
      <SavedGrid
        items={posts}
        loading={loading}
        ready={ready}
        hasMore={hasMore}
        error={error}
        empty={t('ig.profile.empty')}
        itemLabel={(i) => (i.video ? t('ig.profile.yourReel') : t('ig.profile.yourPost'))}
        header={header}
        onLoad={run}
      />
      {!ready && !profile && <Muted style={{ textAlign: 'center' }}>{t('ig.opening')}</Muted>}
    </View>
  );
}
