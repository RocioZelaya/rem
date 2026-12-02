import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { forwardRef } from 'react';
import { TextInput, TextInputProps, View } from 'react-native';
import { useInSheet } from './sheets/SheetHost';
import { Label } from './Text';
import { colors, fonts, radius } from '@/theme/tokens';

const fieldStyle = {
  fontFamily: fonts.body,
  fontSize: 16,
  color: colors.ink,
  backgroundColor: colors.paper,
  borderRadius: radius.field,
  borderWidth: 1,
  borderColor: colors.line,
  paddingHorizontal: 12,
  minHeight: 46,
} as const;

/**
 * Campo de texto. Dentro de una sheet usa el input de la sheet para manejar bien el teclado.
 * `readOnly` (DIS-13): se ve igual pero no toma foco ni abre el teclado; vacío no se muestra.
 */
export const Field = forwardRef<TextInput, TextInputProps & { label?: string; bare?: boolean; readOnly?: boolean }>(function Field(
  { label, bare, style, readOnly, ...p },
  ref,
) {
  const inSheet = useInSheet();
  if (readOnly && !p.value) return null;
  const Input = (inSheet ? BottomSheetTextInput : TextInput) as typeof TextInput;
  const input = (
    <Input
      ref={ref}
      placeholderTextColor={colors.inkFaint}
      accessibilityLabel={label}
      {...p}
      {...(readOnly && { editable: false, autoFocus: false, focusable: false })}
      style={[bare ? { fontFamily: fonts.body, fontSize: 16, color: colors.ink, padding: 0 } : fieldStyle, p.multiline && { paddingVertical: 10, textAlignVertical: 'top' }, style]}
    />
  );
  if (!label) return input;
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      {input}
    </View>
  );
});
