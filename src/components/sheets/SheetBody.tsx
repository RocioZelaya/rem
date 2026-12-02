import { BottomSheetScrollView, BottomSheetView } from '@gorhom/bottom-sheet';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Title } from '../Text';
import { space } from '@/theme/tokens';

/** Contenido estándar de una sheet: título, acciones a la derecha y cuerpo con o sin scroll */
export function SheetBody({ title, right, scroll, children }: {
  title?: string;
  right?: ReactNode;
  scroll?: boolean;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const content = (
    <>
      {(title || right) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 40 }}>
          {title && (
            <Title variant="hero" style={{ flex: 1, fontSize: 22, lineHeight: 28 }}>
              {title}
            </Title>
          )}
          {right}
        </View>
      )}
      {children}
    </>
  );
  const style = { paddingHorizontal: 18, paddingTop: space.xs, paddingBottom: insets.bottom + space.xl, gap: 14 };
  return scroll ? (
    <BottomSheetScrollView contentContainerStyle={style} keyboardShouldPersistTaps="handled">
      {content}
    </BottomSheetScrollView>
  ) : (
    <BottomSheetView style={style}>{content}</BottomSheetView>
  );
}
