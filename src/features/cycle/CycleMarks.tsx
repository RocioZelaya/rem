import { Text, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { colors, fonts } from '@/theme/tokens';
import type { DayMark } from './predict';

/** Marcas chiquitas debajo del número del día: regla, ovulación, relaciones (corazoncito) y cantidad de eventos */
export function CycleMarks({ mark, count }: { mark?: DayMark; count: number }) {
  return (
    <>
      {mark?.period === 'logged' && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.rose }} />}
      {mark?.period === 'expected' && <View style={{ width: 6, height: 6, borderRadius: 3, borderWidth: 1.5, borderColor: colors.rose }} />}
      {/* se esperaba ese día y no llegó: anillo punteado y más tenue */}
      {mark?.period === 'late' && (
        <View style={{ width: 6, height: 6, borderRadius: 3, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.rose, opacity: 0.6 }} />
      )}
      {mark?.ovulation && <Icon name="flower" size={10} color="#3C6175" stroke={1.6} />}
      {mark?.sex && <Icon name="heartFill" size={8} color={colors.rose} />}
      {count > 0 &&
        (count <= 3 ? (
          Array.from({ length: count }, (_, i) => <View key={i} style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: colors.moss }} />)
        ) : (
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 9, color: colors.moss }}>{count}</Text>
        ))}
    </>
  );
}
