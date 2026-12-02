import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { confirm } from '@/components/sheets/dialogs';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';
import { postPhoto, type StoryStep } from '../stories';

const stepLabel = (s: StoryStep): string => (s === 'publicada' ? t('ig.post.published') : t(`ig.steps.${s}`));

/** Crear un post (IG-19): foto de la cámara o la galería, texto, y se publica en tu cuenta con la API oficial */
function PostComposer({ onPosted }: { onPosted?: () => void }) {
  const { close } = useSheet();
  const [uri, setUri] = useState<string | null>(null);
  const [ratio, setRatio] = useState(4 / 5);
  const [caption, setCaption] = useState('');
  const [step, setStep] = useState<StoryStep | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = !!step && step !== 'publicada';

  const pick = async (camera: boolean) => {
    setError(null);
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true };
    if (!perm.granted) return setError(t('ig.post.cameraPermission'));
    // 4:5 es lo más alto que acepta el feed de Instagram
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [4, 5], quality: 1 };
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled) return;
    const a = res.assets[0];
    setUri(a.uri);
    if (a.width && a.height) setRatio(Math.min(Math.max(a.width / a.height, 4 / 5), 1.91));
  };

  const publish = async () => {
    if (!uri || busy) return;
    if (!(await confirm({ title: t('ig.post.confirmTitle'), message: t('ig.post.confirmMsg'), confirmLabel: t('ig.publish') }))) return;
    try {
      setStep('preparando');
      await postPhoto(uri, caption, setStep);
      onPosted?.();
      setTimeout(close, 900);
    } catch (e) {
      setStep(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <SheetBody scroll title={t('ig.post.title')}>
      {uri ? (
        <Image source={{ uri }} contentFit="cover" style={{ width: '100%', aspectRatio: ratio, borderRadius: 14, backgroundColor: colors.paperDeep }} />
      ) : (
        <Muted>{t('ig.post.intro')}</Muted>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label={uri ? t('ig.post.anotherPhoto') : t('ig.post.takePhoto')} icon="camera" tone="soft" style={{ flex: 1 }} onPress={() => pick(true)} disabled={busy} />
        <Button label={t('common.gallery')} tone="soft" style={{ flex: 1 }} onPress={() => pick(false)} disabled={busy} />
      </View>
      {uri && (
        <>
          <Field label={t('ig.post.caption')} value={caption} onChangeText={setCaption} placeholder={t('ig.post.captionPlaceholder')} multiline maxLength={2200} style={{ minHeight: 90, textAlignVertical: 'top' }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {busy && <ActivityIndicator color={colors.rose} />}
            {step && <Muted style={{ flex: 1 }}>{stepLabel(step)}</Muted>}
          </View>
          <Button label={t('ig.publish')} onPress={publish} disabled={busy || step === 'publicada'} />
        </>
      )}
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
    </SheetBody>
  );
}

export const openPostSheet = (onPosted?: () => void) => openSheet(() => <PostComposer onPosted={onPosted} />);
