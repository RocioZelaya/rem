import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { t } from '@/i18n';
import { fmt } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';
import { storiesPosted } from './stories';
import { safePush } from '@/lib/nav';
import { canComposeVideo } from '../../../modules/rem-video';

/** Sacar o elegir una foto: se abre el editor (textos) y desde ahí se publica como story de Instagram */
function StoryComposer() {
  const { close } = useSheet();
  const [error, setError] = useState<string | null>(null);
  const posted = useQuery(() => storiesPosted());

  // videos solo donde se pueden armar (Android con el módulo rem-video; en iOS sigue con fotos, LIM-15)
  const videos = canComposeVideo();

  const pick = async (source: 'photo' | 'video' | 'gallery') => {
    setError(null);
    const camera = source !== 'gallery';
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true };
    if (!perm.granted) return setError(t('x.cameraPermission'));
    const opts: ImagePicker.ImagePickerOptions =
      source === 'video'
        ? { mediaTypes: ['videos'], videoMaxDuration: 60, quality: 1 }
        : { mediaTypes: source === 'gallery' && videos ? ['images', 'videos'] : ['images'], allowsEditing: true, aspect: [9, 16], quality: 1 };
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled) return;
    const a = res.assets[0];
    const video = a.type === 'video';
    // la sheet se cierra antes de pasar a otra pantalla
    close();
    safePush({ pathname: '/ig-story-editor', params: { uri: a.uri, kind: video ? 'video' : 'image', durationMs: String(video ? (a.duration ?? 0) : 0) } });
  };

  return (
    <SheetBody scroll title={t('x.story.title')}>
      <Muted>{videos ? t('story.sheet.help') : t('x.story.help')}</Muted>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label={t('x.story.takePhoto')} icon="camera" tone="soft" style={{ flex: 1 }} onPress={() => pick('photo')} />
        {videos && <Button label={t('story.sheet.recordVideo')} tone="soft" style={{ flex: 1 }} onPress={() => pick('video')} />}
      </View>
      <Button label={t('common.gallery')} tone="soft" onPress={() => pick('gallery')} />

      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}

      {posted.length > 0 && (
        <View style={{ gap: 8 }}>
          <Muted>{t('x.story.postedFromRem')}</Muted>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {posted.map((s) => (
              <View key={s.id} style={{ gap: 2 }}>
                <Image source={{ uri: s.local_uri }} contentFit="cover" style={{ width: 64, aspectRatio: 9 / 16, borderRadius: 8, backgroundColor: colors.paperDeep }} />
                <Text style={{ fontFamily: fonts.body, fontSize: 10, color: colors.inkSoft }}>{fmt(new Date(s.posted_at), t('x.story.postedDate'))}</Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </SheetBody>
  );
}

export const openStorySheet = () => openSheet(() => <StoryComposer />);
