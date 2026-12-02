import { router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Modal, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gallery, ViewerTop, ZoomPhoto } from '@/components/viewer';
import { useXPauseWhileFocused } from '@/features/brainrot/useXBudget';
import { photoSize, useXPhotos } from '@/features/brainrot/x/photos';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';

/**
 * Fotos de un tweet a pantalla completa, enteras, sobre el papel (DIS-14, X-05); se desliza entre ellas
 * o se toca un puntito. Va en un Modal: así queda arriba de todo aunque se abra desde un hilo
 * (las sheets se dibujan encima de las pantallas) y al cerrarla el hilo sigue ahí.
 */
export default function XPhoto() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { start, pause } = useLocalSearchParams<{ start?: string; pause?: string }>();
  // abierta desde algo que no cuenta (hilo, perfil, guardados), la foto tampoco cuenta
  useXPauseWhileFocused(pause === '1');
  const urls = useXPhotos((s) => s.urls);
  const first = Math.min(Math.max(0, Number(start) || 0), Math.max(0, urls.length - 1));
  const [index, setIndex] = useState(first);

  // las vecinas se piden enseguida: al deslizar ya están (antes cada foto grande arrancaba de cero y se veía el papel vacío)
  useEffect(() => {
    const near = urls.filter((_, i) => Math.abs(i - index) <= 2);
    // a disco: en memoria se guardaba cada foto grande entera (~16 MB) además de la que se ve
    if (near.length) Image.prefetch(near, 'disk').catch(() => {});
  }, [urls, index]);

  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => router.back()}>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.paper }}>
        <Gallery
          items={urls}
          keyOf={(u, i) => `${i}:${u}`}
          width={width}
          height={height}
          frame={{ top: insets.top + 60, bottom: insets.bottom + 56, side: 14 }}
          dotsBottom={insets.bottom + 16}
          initial={first}
          onIndexChange={setIndex}
          renderSlide={(uri, _, { box, onZoomChange }) => (
            <ZoomPhoto uri={uri} fallbacks={[photoSize(uri, 'medium'), photoSize(uri, 'small')]} width={box.width} height={box.height} onZoomChange={onZoomChange} accessibilityLabel={t('x.photo.a11y')} />
          )}
        />
        <ViewerTop onClose={() => router.back()} at={index} count={urls.length} />
      </GestureHandlerRootView>
    </Modal>
  );
}
