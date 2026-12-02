import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { Card } from '@/components/Layout';
import { notify } from '@/components/sheets/dialogs';
import { useDirty, useDismissGuard } from '@/components/sheets/guard';
import { SheetBody } from '@/components/sheets/SheetBody';
import { openSheet } from '@/components/sheets/store';
import { Label, Muted } from '@/components/Text';
import { books } from '@/db/kindle';
import { msg, t } from '@/i18n';
import { colors } from '@/theme/tokens';
import { DEFAULT_ROOTS, getPassword, getRoots, saveConnection, savePassword, saveRoots, useConnection, useInbox } from './connection';
import { kindleMessage, planKindleRenames, testConnection } from './device';
import { pickStatsFile } from './files';
import { SendTo } from './OutboxSheet';
import { openRenamePreview } from './RenameSheet';
import { readStatsFile } from './statsFile';

/** Nombre del aparato y contraseña de fábrica de KOReader: iguales en todos los idiomas */
const KINDLE = 'Kindle'; // i18n-ok
const DEFAULT_PASSWORD = 'root'; // i18n-ok

function KindleSettings() {
  const conn = useConnection();
  const [host, setHost] = useState(conn.host);
  const [port, setPort] = useState(String(conn.port));
  const [password, setPasswordState] = useState('');
  // la guardada llega después (SecureStore): si ya empezaste a escribir, no se pisa
  const touched = useRef(false);
  const setPassword = (v: string) => {
    touched.current = true;
    setPasswordState(v);
  };
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState(false);
  const inbox = useInbox();
  const [roots, setRoots] = useState(() => getRoots().join('\n'));

  useEffect(() => {
    getPassword().then((p) => {
      if (!touched.current) setPasswordState(p);
    });
  }, []);

  const save = async () => {
    saveConnection({ host: host.trim(), port: Number(port) || 2222 });
    await savePassword(password);
    saveRoots(roots.split('\n'));
  };

  // DIS-10: cerrar sin "guardar y probar" guarda lo escrito (la contraseña cuenta solo si la tocaste)
  const dirty = useDirty({ host, port, roots }) || touched.current;
  useDismissGuard({ dirty, save: () => void save(), saved: t('kindle.settings.saved') });

  const test = async () => {
    await save();
    setBusy(true);
    try {
      const n = await testConnection();
      notify(t('kindle.settings.connectedTitle'), t('kindle.settings.connected', { count: n }));
    } catch (e) {
      notify(t('kindle.settings.connectFailed'), kindleMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // KIN-06: busca los libros del Kindle con nombres sucios y muestra antes → después para confirmar
  const cleanNames = async () => {
    await save();
    setNaming(true);
    try {
      const plan = await planKindleRenames();
      if (plan.ops.length || plan.skipped.length) openRenamePreview(plan);
      else notify(t('kindle.rename.allCleanTitle'), t('kindle.rename.allClean'));
    } catch (e) {
      notify(t('kindle.rename.failed'), kindleMessage(e));
    } finally {
      setNaming(false);
    }
  };

  const importByUsb = async () => {
    const uri = await pickStatsFile();
    if (!uri) return;
    try {
      const r = books.importFromKindle(await readStatsFile(uri), []);
      notify(t('kindle.settings.importedTitle'), t('kindle.settings.imported', { added: r.added, updated: r.updated }));
    } catch (e) {
      notify(t('kindle.settings.importFailed'), t('kindle.settings.importFailedMessage', { error: String(e) }));
    }
  };

  return (
    <SheetBody scroll title={KINDLE}>
      <Card style={{ gap: 6, backgroundColor: colors.paper }}>
        <Label>{t('kindle.settings.howTo')}</Label>
        {msg().kindle.settings.steps.map((s, i) => (
          <Muted key={i}>
            {i + 1}. {s}
          </Muted>
        ))}
      </Card>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 2 }}>
          <Field label={t('kindle.settings.ip')} value={host} onChangeText={setHost} placeholder="192.168.0.23" keyboardType="numeric" autoCapitalize="none" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label={t('kindle.settings.port')} value={port} onChangeText={setPort} keyboardType="number-pad" />
        </View>
      </View>
      <Field label={t('kindle.settings.password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" placeholder={DEFAULT_PASSWORD} />

      <Label>{t('kindle.settings.roots')}</Label>
      <Muted>{t('kindle.settings.rootsHint')}</Muted>
      <Field value={roots} onChangeText={setRoots} multiline autoCapitalize="none" placeholder={DEFAULT_ROOTS.join('\n')} style={{ minHeight: 70, fontSize: 14 }} />
      {busy ? <ActivityIndicator color={colors.moss} /> : <Button label={t('kindle.settings.saveTest')} icon="check" onPress={test} />}

      <Label>{t('kindle.settings.sendWhere')}</Label>
      <SendTo path={inbox} />

      <Label>{t('kindle.rename.label')}</Label>
      <Muted>{t('kindle.rename.hint')}</Muted>
      {naming ? <ActivityIndicator color={colors.moss} /> : <Button label={t('kindle.rename.button')} icon="pencil" tone="soft" onPress={cleanNames} />}

      <Label>{t('kindle.settings.noWifi')}</Label>
      <Muted>
        {Platform.OS === 'ios'
          ? t('kindle.settings.noWifiIos')
          : t('kindle.settings.noWifiAndroid')}
      </Muted>

      <Button label={t('kindle.settings.importFile')} tone="soft" onPress={importByUsb} />
    </SheetBody>
  );
}

export const openKindleSettings = () => openSheet(() => <KindleSettings />);
