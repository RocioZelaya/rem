import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { IconButton } from '@/components/Button';
import { Muted, Title } from '@/components/Text';
import { fridgle } from '@/db/fridgle';
import { FRIDGLE_PREFIX } from '@/features/fridgle/parse';
import { CHROME_UA } from '@/features/brainrot/x/XBridge';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';

/**
 * Antes de que cargue el juego: pone en su localStorage los días que rem ya conoce y que falten
 * (así el "History" del propio juego muestra todo).
 */
const seedScript = (days: Record<string, string>) => `
(function () {
  try {
    var days = ${JSON.stringify(days)};
    Object.keys(days).forEach(function (k) { if (!localStorage.getItem(k)) localStorage.setItem(k, days[k]); });
  } catch (e) {}
})();
true;`;

/** Mientras se juega: cada 2 s manda a rem los días que cambiaron */
const WATCH = `
(function () {
  var last = {};
  function tick() {
    var changed = {}, any = false;
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k.indexOf(${JSON.stringify(FRIDGLE_PREFIX)}) !== 0) continue;
      var v = localStorage.getItem(k);
      if (last[k] !== v) { last[k] = v; changed[k] = v; any = true; }
    }
    if (any) window.ReactNativeWebView.postMessage(JSON.stringify({ fridgle: changed }));
  }
  tick();
  setInterval(tick, 2000);
})();
true;`;

/** Fridgle (fridgle.net) dentro de rem: el poema del día y la historia quedan guardados en notas */
export default function FridglePlay() {
  const insets = useSafeAreaInsets();
  const { day } = useLocalSearchParams<{ day?: string }>();
  // se calcula una vez al abrir: el juego después escribe solo
  const seed = useMemo(() => seedScript(fridgle.raw()), []);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data) as { fridgle?: Record<string, string> };
      if (msg.fridgle) fridgle.save(msg.fridgle);
    } catch {
      // mensajes del sitio que no son nuestros
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
        <IconButton name="close" label={t('common.Close')} onPress={() => router.back()} />
        <View style={{ flex: 1 }}>
          <Title>{day ? t('cycle.fridgle.title') : t('cycle.fridgle.titleToday')}</Title>
          <Muted>{t('cycle.fridgle.savedIn')}</Muted>
        </View>
      </View>
      <WebView
        source={{ uri: day ? `https://fridgle.net/#d=${day}` : 'https://fridgle.net/' }}
        userAgent={CHROME_UA}
        domStorageEnabled
        injectedJavaScriptBeforeContentLoaded={seed}
        injectedJavaScript={WATCH}
        onMessage={onMessage}
        setSupportMultipleWindows={false}
        style={{ flex: 1, backgroundColor: colors.card }}
      />
    </View>
  );
}
