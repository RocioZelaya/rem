import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { BackHandler, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { PaperCard } from '@/components/PaperCard';
import { Button, IconButton } from '@/components/Button';
import { Muted, Title } from '@/components/Text';
import { mmss, useXBudget } from '@/features/brainrot/useXBudget';
import { REM_SKIN } from '@/features/brainrot/x/scripts';
import { CHROME_UA } from '@/features/brainrot/x/XBridge';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';

const ALLOWED_HOSTS = /(^|\.)(x\.com|twitter\.com|twimg\.com)$/;

/** JS que corre dentro de x.com: oculta navegación, bloquea secciones y cuenta tweets que entran en pantalla (i18n-ok: no es texto de rem) */
const injected = `
(function () {
  if (window.__rem) return; window.__rem = true;
  var send = function (o) { window.ReactNativeWebView.postMessage(JSON.stringify(o)); };
  var css = document.createElement('style');
  css.textContent = '[data-testid="sidebarColumn"],header[role="banner"],nav[role="navigation"],[data-testid="BottomBar"],[data-testid="GrokDrawer"],[data-testid="DMDrawer"],[aria-label="Grok"],a[href="/explore"],a[href^="/i/grok"],a[href^="/i/chat"],a[href^="/messages"]{display:none!important}';
  document.documentElement.appendChild(css);
  var ALLOWED = [/^\\/home\\/?$/, /^\\/[^\\/]+\\/status\\/\\d+/, /^\\/i\\/flow\\//, /^\\/login/, /^\\/logout/, /^\\/account\\//];
  var seen = {}; var total = 0; var watched = new WeakSet();
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      var a = e.target.querySelector('a[href*="/status/"]');
      var id = a && a.getAttribute('href');
      // contado (o ya visto): no se lo sigue mirando
      if (id) io.unobserve(e.target);
      if (!id || seen[id]) return;
      seen[id] = 1; total++; send({ type: 'seen', total: total });
    });
  }, { threshold: 0.6 });
  var lastPath = '';
  function scan() {
    var p = location.pathname;
    lastPath = p;
    if (!ALLOWED.some(function (r) { return r.test(p); })) { location.replace('/home'); return; }
    if (!/^\\/home/.test(p)) return;
    // la web nueva de x.com (nov 2026) ya no marca los artículos con data-testid
    document.querySelectorAll('article').forEach(function (el) {
      if (watched.has(el)) return; watched.add(el); io.observe(el);
    });
  }
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  // los artículos nuevos los ve el MutationObserver; esto solo mira si cambió la dirección (barato)
  setInterval(function () { if (location.pathname !== lastPath) scan(); }, 1500);
  scan();
})();
true;
`;

export default function XSession() {
  const insets = useSafeAreaInsets();
  const { state, secondsLeft, config, start, seen, end } = useXBudget();
  const started = useRef(false);

  useEffect(() => {
    if (!started.current) {
      started.current = true;
      start();
    }
  }, [start]);

  const close = () => {
    end();
    router.back();
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data);
      if (msg.type === 'seen') seen(msg.total);
    } catch {}
  };

  const active = state.status === 'active';
  const count = active ? state.seen : config.tweetsPerSession;

  return (
    <View style={{ flex: 1, backgroundColor: colors.blush, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, gap: 10 }}>
        <IconButton name="close" label={t('x.session.close')} onPress={close} />
        <Title style={{ fontSize: 18, flex: 1 }}>
          {t('x.session.count', { count, total: config.tweetsPerSession })}
        </Title>
        {active && <Muted style={{ fontSize: 14 }}>{mmss(secondsLeft)}</Muted>}
      </View>
      <View style={{ height: 3, backgroundColor: colors.paperDeep }}>
        <View style={{ height: 3, width: `${(count / config.tweetsPerSession) * 100}%`, backgroundColor: colors.clay }} />
      </View>

      {active ? (
        <WebView
          source={{ uri: 'https://x.com/home' }}
          injectedJavaScript={REM_SKIN + injected}
          webviewDebuggingEnabled={__DEV__}
          onMessage={onMessage}
          userAgent={CHROME_UA}
          domStorageEnabled
          thirdPartyCookiesEnabled
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={(req) => {
            try {
              const host = new URL(req.url).hostname;
              return ALLOWED_HOSTS.test(host) || req.url.startsWith('about:');
            } catch {
              return false;
            }
          }}
          style={{ flex: 1, backgroundColor: colors.card }}
        />
      ) : (
        <Animated.View entering={FadeIn} style={{ flex: 1, justifyContent: 'center', padding: 28 }}>
          <PaperCard id="x-done" paper="pinned">
            <Title variant="hero">{t('x.session.done')}</Title>
            <Muted style={{ marginTop: 6, fontSize: 14 }}>{t('x.session.comeBack', { time: mmss(secondsLeft) })}</Muted>
          </PaperCard>
          <View style={{ marginTop: 20 }}>
            <Button label={t('x.session.back')} onPress={() => router.back()} />
          </View>
        </Animated.View>
      )}
    </View>
  );
}
