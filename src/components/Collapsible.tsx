import { ReactNode, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { colors, fonts, motion } from '@/theme/tokens';
import { Icon } from './Icon';
import { Press } from './Press';

/** Sección con encabezado que se abre y cierra; `right` va al lado del título (p. ej. un total) */
export function Collapsible({
  title,
  right,
  initiallyOpen = false,
  level = 1,
  children,
}: {
  title: string;
  right?: string;
  initiallyOpen?: boolean;
  /** 1 = sección grande, 2 = subsección */
  level?: 1 | 2;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const big = level === 1;
  return (
    <View>
      <CollapsibleHeader title={title} right={right} open={open} level={level} onToggle={() => setOpen((o) => !o)} />
      {open && (
        <Animated.View entering={FadeIn.duration(motion.sheet.duration)} exiting={FadeOut.duration(160)} style={{ paddingLeft: big ? 10 : 0 }}>
          {children}
        </Animated.View>
      )}
    </View>
  );
}

/** El encabezado de una sección plegable, solo (para listas virtualizadas que manejan qué está abierto) */
export function CollapsibleHeader({ title, right, open, level = 1, onToggle }: { title: string; right?: string; open: boolean; level?: 1 | 2; onToggle: () => void }) {
  const big = level === 1;
  return (
    <Press
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${title}${right ? `, ${right}` : ''}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingVertical: 4 }}
    >
      <Text style={{ fontFamily: big ? fonts.title : fonts.bodyBold, fontSize: big ? 18 : 15, color: colors.ink }}>{title}</Text>
      {/* `right` ocupa lo que queda y baja de renglón si no entra (p. ej. "$X · debés $Y · te deben $Z", GM-06) */}
      {right ? (
        <Text style={{ flex: 1, fontFamily: fonts.bodySemi, fontSize: 13, color: colors.inkSoft }}>{right}</Text>
      ) : (
        <View style={{ flex: 1 }} />
      )}
      <Icon name={open ? 'up' : 'down'} size={18} color={colors.inkSoft} />
    </Press>
  );
}
