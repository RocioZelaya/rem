import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { Field } from '@/components/Field';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { useX, type XError } from './XBridge';

const MAX = 280;
const MAX_PHOTOS = 4;

/** Achica la foto (lado mayor 1600 px) y la pasa a base64 para cargarla en el editor de x.com */
async function toUpload(uri: string, i: number) {
  const ref = await ImageManipulator.manipulate(uri).renderAsync();
  const scale = Math.min(1, 1600 / Math.max(ref.width, ref.height));
  const out = await (await ImageManipulator.manipulate(uri).resize({ width: Math.round(ref.width * scale) }).renderAsync()).saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.85,
    base64: true,
  });
  return { b64: out.base64 ?? '', type: 'image/jpeg', name: `rem-${i + 1}.jpg` };
}

/** Escribir un tweet nuevo, con hasta 4 fotos */
function Compose() {
  const api = useX();
  const { close } = useSheet();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const left = MAX - Array.from(text).length;

  const pick = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true };
    if (!perm.granted) return setError(t('x.cameraPermission'));
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsMultipleSelection: !camera, selectionLimit: MAX_PHOTOS - photos.length };
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!res.canceled) setPhotos((p) => [...p, ...res.assets.map((a) => a.uri)].slice(0, MAX_PHOTOS));
  };

  const publish = async () => {
    if ((!text.trim() && !photos.length) || left < 0 || step) return;
    setError(null);
    try {
      setStep(photos.length ? t('x.compose.preparing') : t('x.compose.publishing'));
      const uploads = await Promise.all(photos.map(toUpload));
      setStep(t('x.compose.publishing'));
      await api.post(text.trim(), uploads);
      close();
    } catch (e) {
      const err = e as XError;
      setError(err.code === 'login' ? t('x.sessionClosed') : err.message || t('x.compose.publishFailed'));
      setStep(null);
    }
  };

  return (
    <SheetBody scroll title={t('x.compose.title')}>
      <Field value={text} onChangeText={setText} placeholder={t('x.compose.placeholder')} multiline autoFocus style={{ minHeight: 110 }} />
      <Text style={{ alignSelf: 'flex-end', fontFamily: fonts.bodySemi, fontSize: 12, color: left < 0 ? colors.clayInk : colors.inkSoft }}>{left}</Text>
      {photos.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {photos.map((u, i) => (
            <View key={u}>
              <Image source={{ uri: u }} contentFit="cover" style={{ width: 74, height: 74, borderRadius: 10, backgroundColor: colors.paperDeep }} />
              <View style={{ position: 'absolute', top: -6, right: -6 }}>
                <IconButton name="close" size={14} label={t('x.compose.removePhoto')} color={colors.ink} onPress={() => setPhotos((p) => p.filter((_, k) => k !== i))} />
              </View>
            </View>
          ))}
        </View>
      )}
      {photos.length < MAX_PHOTOS && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label={t('x.compose.camera')} icon="camera" tone="soft" style={{ flex: 1 }} onPress={() => pick(true)} disabled={!!step} />
          <Button label={t('common.gallery')} tone="soft" style={{ flex: 1 }} onPress={() => pick(false)} disabled={!!step} />
        </View>
      )}
      {step ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIndicator color={colors.moss} />
          <Muted>{step}</Muted>
        </View>
      ) : (
        <Button label={t('x.compose.publish')} icon="send" onPress={publish} disabled={(!text.trim() && !photos.length) || left < 0} />
      )}
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
    </SheetBody>
  );
}

export const openCompose = () => openSheet(() => <Compose />);
