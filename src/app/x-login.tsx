import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Image, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Button, IconButton } from '@/components/Button';
import { Card } from '@/components/Layout';
import { Muted, Title } from '@/components/Text';
import { saveXAccount } from '@/features/brainrot/x/account';
import { LOGOUT_SCRIPT } from '@/features/brainrot/x/scripts';
import type { XAccount } from '@/features/brainrot/x/types';
import { t } from '@/i18n';
import { CHROME_UA, useX } from '@/features/brainrot/x/XBridge';
import { colors, fonts } from '@/theme/tokens';

const LOGIN = 'https://x.com/i/flow/login';
const LOGOUT = 'https://x.com/logout';
const HOME = /^https:\/\/(www\.)?(x|twitter)\.com\/home/;

type Step =
  { kind: 'login' } | { kind: 'checking' } | { kind: 'confirm'; account: XAccount | null } | { kind: 'logout'; then: 'login' | 'close' };

/**
 * Login de X dentro de rem. Sin scripts ni filtros de dominios: el flujo de X
 * usa varios dominios y redirecciones. Con el user-agent de Chrome no entra en loop.
 * Al llegar al inicio, rem muestra qué cuenta quedó abierta y pide confirmarla.
 */
export default function XLogin() {
  const insets = useSafeAreaInsets();
  const api = useX();
  const { logout, relogin } = useLocalSearchParams<{ logout?: string; relogin?: string }>();
  const [step, setStep] = useState<Step>(logout ? { kind: 'logout', then: relogin ? 'login' : 'close' } : { kind: 'login' });
  const checking = useRef(false);

  const verify = async () => {
    if (checking.current) return;
    checking.current = true;
    setStep({ kind: 'checking' });
    const account = await api.account().catch(() => null);
    checking.current = false;
    setStep({ kind: 'confirm', account });
  };

  const switchAccount = () => {
    saveXAccount(null);
    setStep({ kind: 'logout', then: 'login' });
  };

  const loggingOut = step.kind === 'logout';
  const uri = loggingOut ? LOGOUT : LOGIN;

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
        <IconButton name="close" label={t('common.Close')} onPress={() => router.back()} />
        <View style={{ flex: 1 }}>
          <Title>{loggingOut ? t('x.login.loggingOut') : t('x.login.title')}</Title>
          <Muted>{loggingOut ? t('x.login.wait') : t('x.login.hint')}</Muted>
        </View>
      </View>
      <WebView
        key={uri}
        source={{ uri }}
        userAgent={CHROME_UA}
        domStorageEnabled
        thirdPartyCookiesEnabled
        setSupportMultipleWindows={false}
        originWhitelist={['*']}
        injectedJavaScript={loggingOut ? LOGOUT_SCRIPT : undefined}
        onNavigationStateChange={(s) => {
          if (step.kind === 'logout') {
            // X confirma el cierre y vuelve a la portada
            if (!s.url.includes('/logout')) {
              if (step.then === 'close') router.back();
              else setStep({ kind: 'login' });
            }
            return;
          }
          if (step.kind === 'login' && HOME.test(s.url)) verify();
        }}
        style={{ flex: 1, backgroundColor: colors.card }}
      />

      {(step.kind === 'checking' || step.kind === 'confirm') && (
        <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(251,247,236,0.96)', justifyContent: 'center', padding: 20 }}>
          {step.kind === 'checking' ? (
            <View style={{ alignItems: 'center', gap: 10 }}>
              <ActivityIndicator color={colors.moss} />
              <Muted>{t('x.login.checking')}</Muted>
            </View>
          ) : (
            <Card style={{ gap: 14, alignItems: 'center', paddingVertical: 22 }}>
              {step.account ? (
                <>
                  <Title>{t('x.login.isThisYou')}</Title>
                  {step.account.avatar ? (
                    <Image
                      source={{ uri: step.account.avatar.replace('_normal', '_200x200') }}
                      style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: colors.paperDeep }}
                    />
                  ) : null}
                  <View style={{ alignItems: 'center' }}>
                    <Text style={{ fontFamily: fonts.title, fontSize: 20, color: colors.ink }}>{step.account.name}</Text>
                    <Muted>@{step.account.handle}</Muted>
                  </View>
                  <Button
                    label={t('x.login.yes')}
                    icon="check"
                    style={{ alignSelf: 'stretch' }}
                    onPress={() => {
                      if (step.kind === 'confirm' && step.account) saveXAccount(step.account);
                      router.back();
                    }}
                  />
                  <Button label={t('x.login.switchAccount')} tone="soft" style={{ alignSelf: 'stretch' }} onPress={switchAccount} />
                </>
              ) : (
                <>
                  <Title>{t('x.login.notSeen')}</Title>
                  <Muted style={{ textAlign: 'center' }}>{t('x.login.notSeenBody')}</Muted>
                  <Button label={t('x.login.retry')} style={{ alignSelf: 'stretch' }} onPress={verify} />
                  <Button label={t('x.login.logout')} tone="soft" style={{ alignSelf: 'stretch' }} onPress={switchAccount} />
                </>
              )}
            </Card>
          )}
        </View>
      )}
    </View>
  );
}
