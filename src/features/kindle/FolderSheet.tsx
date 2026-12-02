import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { notify } from '@/components/sheets/dialogs';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Body, Label, Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { getInbox, KINDLE_PATHS, saveInbox } from './connection';
import { kindleMessage, listFolders, makeFolder } from './device';
import { dirOf, prettyFolder } from './scan';

const Row = ({ label, icon, onPress }: { label: string; icon: 'book' | 'up'; onPress: () => void }) => (
  <Press
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}
  >
    <Icon name={icon} size={20} color={colors.moss} />
    <Body numberOfLines={1} style={{ flex: 1, fontFamily: fonts.bodySemi }}>
      {label}
    </Body>
    {icon === 'book' && <Icon name="forward" size={16} color={colors.inkFaint} />}
  </Press>
);

export interface FolderPickerProps {
  /**
   * KIN-12: qué hacer con la carpeta elegida (la sheet se cierra antes de llamarlo). Sin esto, elige la carpeta a donde
   * se mandan los archivos (KIN-04, `saveInbox`).
   */
  onPick?: (path: string) => void;
  /** dónde arranca (por defecto, la de arriba de la carpeta de envío) */
  start?: string;
  title?: string;
  pickLabel?: string;
  /** el renglón chico de arriba (por defecto "ahora se manda a …") */
  note?: string;
}

/** Explorador de carpetas del Kindle por SFTP: entrar, subir, crear y "elegir esta" (KIN-04; KIN-12 con `onPick`) */
function FolderPicker({ onPick, start, title, pickLabel, note }: FolderPickerProps) {
  const { close } = useSheet();
  const chosen = getInbox();
  // arranca en la de arriba de la elegida, para verla en la lista
  const [path, setPath] = useState(() => start ?? (chosen === KINDLE_PATHS.base ? chosen : dirOf(chosen)));
  const [folders, setFolders] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');

  useEffect(() => {
    // si se cambia de carpeta antes de que conteste el Kindle, la respuesta vieja se descarta
    let cancelled = false;
    setFolders(null);
    setError(null);
    listFolders(path).then(
      (f) => !cancelled && setFolders(f),
      (e) => !cancelled && setError(kindleMessage(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [path]);

  const create = async () => {
    const name = newName.trim().replace(/[\\/:*?"<>|]/g, '_');
    if (!name) return;
    try {
      await makeFolder(`${path}/${name}`);
      setNewName('');
      setPath(`${path}/${name}`);
    } catch (e) {
      notify(t('kindle.folders.createFailed'), kindleMessage(e));
    }
  };

  const pick = () => {
    close();
    if (onPick) onPick(path);
    else saveInbox(path);
  };

  return (
    <SheetBody scroll title={title ?? t('kindle.folders.title')}>
      <View style={{ gap: 2 }}>
        <Label>{t('kindle.folders.youAreIn')}</Label>
        <Body style={{ fontFamily: fonts.bodySemi }}>{prettyFolder(path)}</Body>
        <Muted style={{ fontSize: 12 }}>{note ?? t('kindle.folders.sendingTo', { folder: prettyFolder(chosen) })}</Muted>
      </View>
      <Button label={pickLabel ?? t('kindle.folders.pick')} icon="check" onPress={pick} />

      {path !== KINDLE_PATHS.base && <Row label={t('kindle.folders.up')} icon="up" onPress={() => setPath(dirOf(path))} />}
      {error ? (
        <Muted>{error}</Muted>
      ) : folders === null ? (
        <ActivityIndicator color={colors.moss} />
      ) : folders.length === 0 ? (
        <Muted>{t('kindle.folders.empty')}</Muted>
      ) : (
        folders.map((f) => <Row key={f} label={f} icon="book" onPress={() => setPath(`${path}/${f}`)} />)
      )}

      <Label>{t('kindle.folders.newHere')}</Label>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Field value={newName} onChangeText={setNewName} placeholder={t('kindle.folders.newPlaceholder')} autoCapitalize="none" />
        </View>
        <Button label={t('kindle.folders.create')} tone="soft" onPress={create} disabled={!newName.trim()} />
      </View>
    </SheetBody>
  );
}

/** KIN-04: elegir a dónde se mandan los archivos (se usa directo como `onPress`: no recibe nada) */
export const openFolderPicker = () => openSheet(() => <FolderPicker />);

/** KIN-12: el mismo explorador, para elegir una carpeta y hacer otra cosa con ella (`onPick`) */
export const pickKindleFolder = (props: FolderPickerProps & { onPick: (path: string) => void }) => openSheet(() => <FolderPicker {...props} />);
