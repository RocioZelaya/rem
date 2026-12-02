import { router, useLocalSearchParams } from 'expo-router';
import { syncService } from '@/features/notify/service';
import { useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Button, IconButton } from '@/components/Button';
import { Card } from '@/components/Layout';
import { Muted, Title } from '@/components/Text';
import { IG_APP_ID, saveIgWeb } from '@/features/brainrot/ig/session';
import { CHROME_UA } from '@/features/brainrot/x/XBridge';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';

/** Después del login: el id viene de la cookie ds_user_id y el usuario, de la API interna */
const WHO_AM_I = `
(function () {
  var id = (document.cookie.match(/ds_user_id=(\\d+)/) || [])[1];
  if (!id) return;
  fetch('/api/v1/users/' + id + '/info/', { headers: { 'X-IG-App-ID': '${IG_APP_ID}' }, credentials: 'include' })
    .then(function (r) { return r.json(); })
    .then(function (j) { window.ReactNativeWebView.postMessage(JSON.stringify({ igLogin: { userId: id, username: j.user && j.user.username } })); })
    .catch(function () { window.ReactNativeWebView.postMessage(JSON.stringify({ igLogin: { userId: id, username: null } })); });
})();
true;`;

/**
 * Login de instagram.com adentro de rem: una sola vez. La sesión queda en el almacén de cookies
 * compartido y la usa el puente de la API interna (IgBridge). No toca la app de Instagram del celu.
 */
export default function IgLogin() {
  const insets = useSafeAreaInsets();
  const { logout } = useLocalSearchParams<{ logout?: string }>();
  const web = useRef<WebView>(null);
  const [account, setAccount] = useState<{ userId: string; username: string | null } | null>(null);
  const [checking, setChecking] = useState(false);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data) as { igLogin?: { userId: string; username: string | null } };
      if (msg.igLogin) {
        setChecking(false);
        setAccount(msg.igLogin);
      }
    } catch {
      // mensajes de la página
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
        <IconButton name="close" label={t('common.Close')} onPress={() => router.back()} />
        <View style={{ flex: 1 }}>
          <Title>{logout ? t('ig.login.loggingOut') : t('ig.login.title')}</Title>
          <Muted>{t('ig.login.subtitle')}</Muted>
        </View>
      </View>
      <WebView
        ref={web}
        source={{ uri: logout ? 'https://www.instagram.com/accounts/logout/' : 'https://www.instagram.com/accounts/login/' }}
        userAgent={CHROME_UA}
        domStorageEnabled
        thirdPartyCookiesEnabled
        sharedCookiesEnabled
        setSupportMultipleWindows={false}
        onMessage={onMessage}
        onNavigationStateChange={(s) => {
          // Fuera del login y de los pasos de verificación, la sesión ya está abierta
          if (s.loading || account || checking) return;
          // Al cerrar sesión, Instagram vuelve al login: listo
          if (logout) {
            if (/accounts\/login|^https:\/\/www\.instagram\.com\/$/.test(s.url)) router.back();
            return;
          }
          if (/^https:\/\/www\.instagram\.com\/(\?|$|direct|explore|[^/]+\/$)/.test(s.url) && !/accounts|challenge|two_factor/.test(s.url)) {
            setChecking(true);
            web.current?.injectJavaScript(WHO_AM_I);
          }
        }}
        style={{ flex: 1, backgroundColor: colors.card }}
      />
      {(checking || account) && (
        <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(251,247,236,0.96)', justifyContent: 'center', padding: 20 }}>
          {checking ? (
            <View style={{ alignItems: 'center', gap: 10 }}>
              <ActivityIndicator color={colors.moss} />
              <Muted>{t('ig.login.checking')}</Muted>
            </View>
          ) : (
            <Card style={{ gap: 14, alignItems: 'center', paddingVertical: 22 }}>
              <Title>{account?.username ? t('ig.login.doneAs', { user: account.username }) : t('common.done')}</Title>
              <Muted style={{ textAlign: 'center' }}>{t('ig.login.doneBody')}</Muted>
              <Button
                label={t('common.done')}
                icon="check"
                style={{ alignSelf: 'stretch' }}
                onPress={() => {
                  if (account) {
                    saveIgWeb({ userId: account.userId, username: account.username ?? '' });
                    syncService();
                  }
                  router.back();
                }}
              />
            </Card>
          )}
        </View>
      )}
    </View>
  );
}
