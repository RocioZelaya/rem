import { Nunito_400Regular, Nunito_600SemiBold, Nunito_700Bold } from '@expo-google-fonts/nunito';
import { Quicksand_500Medium, Quicksand_600SemiBold, Quicksand_700Bold } from '@expo-google-fonts/quicksand';
import { AbrilFatface_400Regular } from '@expo-google-fonts/abril-fatface';
import { BebasNeue_400Regular } from '@expo-google-fonts/bebas-neue';
import { Caveat_700Bold } from '@expo-google-fonts/caveat';
import { CourierPrime_700Bold } from '@expo-google-fonts/courier-prime';
import { Fredoka_600SemiBold } from '@expo-google-fonts/fredoka';
import { PermanentMarker_400Regular } from '@expo-google-fonts/permanent-marker';
import { PlayfairDisplay_700Bold } from '@expo-google-fonts/playfair-display';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Button } from '@/components/Button';
import { SheetHost } from '@/components/sheets/SheetHost';
import { UndoToast } from '@/components/UndoToast';
import { IgBridgeProvider } from '@/features/brainrot/ig/IgBridge';
import { useIgTokenRefresh } from '@/features/brainrot/useIgTokenRefresh';
import { XBridgeProvider } from '@/features/brainrot/x/XBridge';
import { useFixedPaymentCheck } from '@/features/fixed/useFixedPaymentCheck';
import { useHealthAutoSync } from '@/features/health/autoSync';
import { ShareProvider } from '@/features/kindle/share';
import { useNotifications } from '@/features/notify/useNotifications';
import { initDb } from '@/db';
import { t } from '@/i18n';
import { STARTUP_DELAY_MS } from '@/lib/startup';
import { colors } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  // Las fuentes también están embebidas por el plugin de expo-font; useFonts queda como respaldo
  const [fontsLoaded] = useFonts({
    Quicksand_500Medium,
    Quicksand_600SemiBold,
    Quicksand_700Bold,
    Nunito_400Regular,
    Nunito_600SemiBold,
    Nunito_700Bold,
    // fuentes de los textos de las stories
    CourierPrime_700Bold,
    PlayfairDisplay_700Bold,
    AbrilFatface_400Regular,
    BebasNeue_400Regular,
    Fredoka_600SemiBold,
    Caveat_700Bold,
    PermanentMarker_400Regular,
  });
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    initDb()
      .then(() => setDbReady(true))
      .catch((e) => {
        // sin base no hay app: en vez de quedar en el splash para siempre, se avisa y se puede reintentar
        console.error('No se pudo abrir la base', e); // i18n-ok (registro)
        setDbError(true);
      });
  }, [attempt]);

  useEffect(() => {
    if ((fontsLoaded && dbReady) || dbError) SplashScreen.hideAsync();
  }, [fontsLoaded, dbReady, dbError]);

  if (dbError)
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32, backgroundColor: colors.paper }}>
        <Text style={{ fontSize: 16, color: colors.ink, textAlign: 'center' }}>{t('common.dbError')}</Text>
        <Button
          label={t('common.retry')}
          onPress={() => {
            setDbError(false);
            setAttempt((n) => n + 1);
          }}
        />
      </View>
    );

  if (!fontsLoaded || !dbReady) return null;

  return <App />;
}

/** La app ya con la base abierta */
function App() {
  useNotifications();
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), STARTUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <ShareProvider>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.paper }}>
        {/* Las sheets se dibujan en el portal de BottomSheetModalProvider: los contextos que usan tienen que estar afuera */}
        <XBridgeProvider>
          <IgBridgeProvider>
            <BottomSheetModalProvider>
              <StatusBar style="dark" />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.paper },
                }}
              >
                <Stack.Screen name="(tabs)" />
                <Stack.Screen
                  name="x-session"
                  options={{
                    animation: 'slide_from_bottom',
                    gestureEnabled: false,
                  }}
                />
                <Stack.Screen name="reel" options={{ animation: 'fade' }} />
                <Stack.Screen name="x-login" options={{ animation: 'slide_from_bottom' }} />
                <Stack.Screen name="fridgle" options={{ animation: 'slide_from_bottom' }} />
                <Stack.Screen name="ig-login" options={{ animation: 'slide_from_bottom' }} />
              <Stack.Screen name="ig-chat" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="ig-story" options={{ animation: 'fade' }} />
              <Stack.Screen name="ig-story-editor" options={{ animation: 'slide_from_bottom', gestureEnabled: false }} />
              <Stack.Screen name="ig-collection" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="ig-saved" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="x-profile" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="x-user" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="ig-profile" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="x-saved" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="x-photo" options={{ animation: 'fade' }} />
              </Stack>
              <SheetHost />
              {settled && <AfterStart />}
            </BottomSheetModalProvider>
            <UndoToast />
          </IgBridgeProvider>
        </XBridgeProvider>
      </GestureHandlerRootView>
    </ShareProvider>
  );
}

/** Salud, "¿lo pagaste?" y el token de IG arrancan después de la primera pintura: no compiten con abrir rem (GEN-06) */
function AfterStart() {
  useHealthAutoSync();
  useFixedPaymentCheck();
  useIgTokenRefresh();
  return null;
}
