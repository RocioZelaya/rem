import { useNavigation } from 'expo-router';
import { useEffect, useRef } from 'react';

type TabNav = { addListener: (e: 'tabPress', cb: () => void) => () => void; isFocused: () => boolean };

/** Volver a tocar la tab en la que ya estás lleva la pantalla arriba de todo */
export function useTabTop(scrollTop: () => void) {
  const navigation = useNavigation() as unknown as TabNav;
  const latest = useRef(scrollTop);
  latest.current = scrollTop;
  useEffect(
    () =>
      navigation.addListener('tabPress', () => {
        // la tab bar avisa antes de navegar: si la pantalla ya estaba enfocada, es un segundo toque
        if (navigation.isFocused()) latest.current();
      }),
    [navigation],
  );
}
