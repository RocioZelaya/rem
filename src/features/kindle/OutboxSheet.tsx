import { useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { notify } from '@/components/sheets/dialogs';
import { SheetBody } from '@/components/sheets/SheetBody';
import { openSheet } from '@/components/sheets/store';
import { Body, Label, Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { outbox } from '@/db/kindle';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { useInbox } from './connection';
import { deviceAvailable, kindleMessage, sendFiles } from './device';
import { kindleName } from './names';
import { forgetDeletedName } from './remove';
import { copyToFolder, pickBooks, removeOutboxFile } from './files';
import { openFolderPicker } from './FolderSheet';
import { prettyFolder } from './scan';

const size = (n: number | null) => (n == null ? '' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** "mandar a: documents › rem" — abre el explorador de carpetas del Kindle (KIN-04) */
export function SendTo({ path }: { path: string }) {
  return (
    <Press
      onPress={openFolderPicker}
      accessibilityRole="button"
      accessibilityLabel={t('kindle.outbox.sendToA11y', { folder: prettyFolder(path) })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.paper }}
    >
      <Icon name="send" size={18} color={colors.moss} />
      <Body numberOfLines={1} style={{ flex: 1 }}>
        {t('kindle.outbox.sendTo')}
        <Body style={{ fontFamily: fonts.bodySemi }}>{prettyFolder(path)}</Body>
      </Body>
      <Muted style={{ fontSize: 13 }}>{t('kindle.outbox.change')}</Muted>
    </Press>
  );
}

/** El Kindle no se monta como disco en el iPhone (y iOS no tiene el selector de carpetas de Android): sin USB */
const USB = Platform.OS === 'android';

function Outbox() {

  const list = useQuery(() => outbox.list());
  const pending = list.filter((f) => !f.sent_at);
  const [busy, setBusy] = useState<'wifi' | 'usb' | null>(null);
  const inbox = useInbox();

  // KIN-08: un libro borrado que se vuelve a mandar con el mismo nombre no se borra en la próxima sincronización
  const forget = () => pending.forEach((f) => forgetDeletedName(kindleName(f.name)));

  const viaWifi = async () => {
    setBusy('wifi');
    forget();
    try {
      await sendFiles(
        pending.map((f) => ({ id: f.id, uri: f.uri, name: f.name })),
        (id) => outbox.markSent(id),
        inbox,
      );
      notify(t('kindle.outbox.doneTitle'), t('kindle.outbox.sentWifi', { folder: prettyFolder(inbox) }));
    } catch (e) {
      notify(t('kindle.outbox.sendFailed'), kindleMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const viaUsb = async () => {
    setBusy('usb');
    forget();
    try {
      const ok = await copyToFolder(
        pending.map((f) => ({ id: f.id, uri: f.uri, name: f.name })),
        (id) => outbox.markSent(id),
      );
      if (ok) notify(t('kindle.outbox.copiedTitle'), t('kindle.outbox.copied', { folder: prettyFolder(inbox) }));
    } catch (e) {
      notify(t('kindle.outbox.copyFailed'), String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SheetBody scroll title={t('kindle.outbox.title')}>
      <Muted>
        {USB
          ? t('kindle.outbox.introUsb')
          : t('kindle.outbox.introNoUsb')}
      </Muted>
      <Button label={t('kindle.outbox.pickFiles')} icon="plus" tone="soft" onPress={() => pickBooks()} />

      <SendTo path={inbox} />

      {list.length === 0 && <Muted>{t('kindle.outbox.empty')}</Muted>}
      {list.map((f) => (
        <View key={f.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}>
          <Icon name="book" size={20} color={f.sent_at ? colors.inkFaint : colors.moss} />
          <View style={{ flex: 1 }}>
            <Body numberOfLines={1} style={{ fontFamily: fonts.bodySemi, color: f.sent_at ? colors.inkSoft : colors.ink }}>
              {f.name}
            </Body>
            <Muted style={{ fontSize: 12 }}>
              {size(f.size)}
              {f.sent_at ? t('kindle.outbox.sent') : ''}
            </Muted>
          </View>
          <IconButton name="close" size={16} label={t('kindle.outbox.removeA11y', { name: f.name })} color={colors.inkSoft} onPress={() => removeOutboxFile(f.id, f.uri)} />
        </View>
      ))}

      {pending.length > 0 && (
        <View style={{ gap: 8 }}>
          <Label>{t('kindle.outbox.unsent', { count: pending.length })}</Label>
          {busy ? (
            <ActivityIndicator color={colors.moss} />
          ) : (
            <>
              <Button label={t('kindle.outbox.sendWifi')} icon="send" onPress={viaWifi} disabled={!deviceAvailable} />
              {USB && (
                <>
                  <Button label={t('kindle.outbox.copyUsb')} tone="soft" onPress={viaUsb} disabled={!deviceAvailable} />
                  <Muted style={{ fontSize: 12 }}>{t('kindle.outbox.usbHint', { folder: prettyFolder(inbox) })}</Muted>
                </>
              )}
            </>
          )}
        </View>
      )}
    </SheetBody>
  );
}

export const openOutbox = () => openSheet(() => <Outbox />);
