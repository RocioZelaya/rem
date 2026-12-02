import * as WebBrowser from 'expo-web-browser';
import { syncService } from '@/features/notify/service';
import { type Href } from 'expo-router';
import { useSheet } from '@/components/sheets/SheetHost';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { Field } from '@/components/Field';
import { Chip } from '@/components/Chip';
import { Card, Toggle } from '@/components/Layout';
import { notify } from '@/components/sheets/dialogs';
import { SheetBody } from '@/components/sheets/SheetBody';
import { openSheet } from '@/components/sheets/store';
import { Body, Label, Muted } from '@/components/Text';
import { getKv, setKv, useQuery } from '@/db';
import { msg, t } from '@/i18n';
import { fmt } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';
import { saveXConfig, useXConfig } from './useXBudget';
import { X_LIMITS } from './xBudget';
import { saveXAccount, useXAccount, X_DEBUG } from './x/account';
import { hydrateTranslations, setNoTranslate, useXStore } from './x/store';
import { languages } from './x/translate';
import { resetIgData } from './ig/inbox';
import { useCollections, useSavedStore } from './ig/media';
import { saveIgWeb, useIgWeb } from './ig/session';
import { clearToken, connect, getToken } from './instagram';
import { safePush } from '@/lib/nav';

function BrainrotSettings() {
  const [token, setToken] = useState('');
  const [current, setCurrent] = useState<{ username?: string; expiresAt: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getToken().then(setCurrent);
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      const username = await connect(token);
      setToken('');
      setCurrent(await getToken());
      notify(t('x.settings.connectedAsTitle', { user: username }), t('x.settings.canPost'));
    } catch (e) {
      notify(t('x.settings.tokenFailed'), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetBody scroll title={t('x.settings.title')}>
      <IgWebSettings />
      <Card style={{ gap: 10, backgroundColor: colors.paper }}>
        <Label>{t('x.settings.igApiLabel')}</Label>
        {current ? (
          <>
            <Body>{t('x.settings.connectedAs', { user: current.username ?? '' })}</Body>
            <Muted>{t('x.settings.tokenExpires', { date: fmt(new Date(current.expiresAt), t('x.settings.tokenDate')) })}</Muted>
            <Button
              label={t('x.settings.disconnect')}
              tone="danger"
              onPress={async () => {
                await clearToken();
                setCurrent(null);
              }}
            />
          </>
        ) : (
          <>
            {msg().x.settings.igSteps.map((s, i) => (
              <Muted key={i}>
                {i + 1}. {s}
              </Muted>
            ))}
            <Button
              label={t('x.settings.openMeta')}
              tone="soft"
              onPress={() => WebBrowser.openBrowserAsync('https://developers.facebook.com/apps/')}
            />
            <Field
              label={t('x.settings.token')}
              value={token}
              onChangeText={setToken}
              // i18n-ok: así empiezan los tokens de Instagram
              placeholder="IGAA…"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />
            <Button label={busy ? t('x.settings.testing') : t('x.settings.saveToken')} onPress={save} disabled={!token.trim() || busy} />
          </>
        )}
      </Card>
      <XSettings />
      <TranslateSettings />
    </SheetBody>
  );
}

function Stepper({
  label,
  value,
  unit,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Body style={{ flex: 1 }}>{label}</Body>
      <IconButton name="down" size={18} label={t('x.settings.less', { unit })} onPress={() => onChange(Math.max(min, value - step))} />
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: colors.ink, minWidth: 64, textAlign: 'center' }}>
        {value} {unit}
      </Text>
      <IconButton name="up" size={18} label={t('x.settings.more', { unit })} onPress={() => onChange(Math.min(max, value + step))} />
    </View>
  );
}

/** Cierra la sheet y después navega: si no, la sheet queda encima de la pantalla nueva */
function useGoTo() {
  const { close } = useSheet();
  return (path: Href) => {
    close();
    setTimeout(() => safePush(path), 250);
  };
}

/** Sesión de instagram.com adentro de rem: chats y stories de las personas que elijas */
function IgWebSettings() {
  const goTo = useGoTo();
  const web = useIgWeb();
  return (
    <Card style={{ gap: 8, backgroundColor: colors.paper }}>
      <Label>{t('x.settings.igWebLabel')}</Label>
      {web ? (
        <>
          <Muted>
            {t('x.settings.igSessionAs')} <Text style={{ fontFamily: fonts.bodyBold, color: colors.ink }}>@{web.username}</Text>
          </Muted>
          <Button
            label={t('x.settings.igLogout')}
            tone="danger"
            onPress={() => {
              saveIgWeb(null);
              syncService();
              resetIgData();
              useSavedStore.setState({ items: [], next: null, at: 0 });
              useCollections.setState({ list: [], items: {} });
              goTo('/ig-login?logout=1');
            }}
          />
        </>
      ) : (
        <>
          <Muted>{t('x.settings.igWebHelp')}</Muted>
          <Button label={t('x.settings.igLogin')} onPress={() => goTo('/ig-login')} />
        </>
      )}
    </Card>
  );
}

function XSettings() {
  const goTo = useGoTo();
  const cfg = useXConfig();
  const account = useXAccount();
  const debug = useQuery(() => getKv(X_DEBUG) === '1');
  return (
    <Card style={{ gap: 8, backgroundColor: colors.paper }}>
      <Label>x</Label>
      <Muted>{t('x.settings.xHelp')}</Muted>
      <Stepper
        label={t('x.settings.tweetsPerHour')}
        unit={t('x.settings.tweetsUnit')}
        value={cfg.tweetsPerSession}
        {...X_LIMITS.tweets}
        onChange={(v) => saveXConfig({ tweetsPerSession: v })}
      />
      <Stepper
        label={t('x.settings.timePerVisit')}
        unit={t('x.settings.minUnit')}
        value={Math.round(cfg.sessionSeconds / 60)}
        {...X_LIMITS.minutes}
        onChange={(v) => saveXConfig({ sessionSeconds: v * 60 })}
      />
      {account ? (
        <>
          <Muted>
            {t('x.settings.xConnectedAs')} <Text style={{ fontFamily: fonts.bodyBold, color: colors.ink }}>@{account.handle}</Text>
          </Muted>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Body style={{ flex: 1 }}>{t('x.settings.debug')}</Body>
            <Toggle label={t('x.settings.debugA11y')} value={debug} onChange={(v) => setKv(X_DEBUG, v ? '1' : '0')} />
          </View>
          <Button
            label={t('x.settings.xLogout')}
            tone="danger"
            onPress={() => {
              saveXAccount(null);
              goTo('/x-login?logout=1');
            }}
          />
        </>
      ) : (
        <Button label={t('x.settings.xLogin')} tone="soft" onPress={() => goTo('/x-login')} />
      )}
    </Card>
  );
}

/** Qué idiomas de X se traducen al idioma de la app: tocar uno lo prende o lo apaga */
function TranslateSettings() {
  const skip = useXStore((s) => s.noTranslate);
  useEffect(hydrateTranslations, []);
  const toggle = (code: string) => setNoTranslate(skip.includes(code) ? skip.filter((c) => c !== code) : [...skip, code]);
  return (
    <Card style={{ gap: 8, backgroundColor: colors.paper }}>
      <Label>{t('x.settings.translateLabel')}</Label>
      <Muted>{t('x.settings.translateHelp')}</Muted>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {languages().map((l) => (
          <Chip key={l.code} small label={l.name} active={!skip.includes(l.code)} onPress={() => toggle(l.code)} />
        ))}
      </View>
    </Card>
  );
}

export const openBrainrotSettings = () => openSheet(() => <BrainrotSettings />);
