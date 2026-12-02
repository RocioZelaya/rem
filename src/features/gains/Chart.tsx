import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { Muted } from '@/components/Text';
import { t } from '@/i18n';
import { fmt } from '@/lib/dates';
import { colors, phaseColor, phaseInk, type PhaseKey } from '@/theme/tokens';

const HEIGHT = 150;

/** Barras por día pintadas con el color de la fase de ese día (fondo pastel, barra oscura) y una línea en tu promedio */
export function Chart({ points, format }: { points: { date: string; value: number | null; phase: PhaseKey | null }[]; format: (v: number) => string }) {
  const [width, setWidth] = useState(0);
  const values = points.map((p) => p.value).filter((v): v is number => v != null);
  const min = Math.min(0, ...values);
  const max = Math.max(...values, 0) || 1;
  const y = (v: number) => HEIGHT - ((v - min) / (max - min)) * (HEIGHT - 8);
  const slot = width / points.length;
  const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

  return (
    <View style={{ gap: 4 }}>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: HEIGHT, borderRadius: 12, overflow: 'hidden' }}>
        {width > 0 && (
          <Svg width={width} height={HEIGHT}>
            {points.map((p, i) =>
              p.phase ? <Rect key={`b${p.date}`} x={i * slot} y={0} width={slot + 0.5} height={HEIGHT} fill={phaseColor[p.phase]} /> : null,
            )}
            {points.map((p, i) =>
              p.value == null ? null : (
                <Rect
                  key={p.date}
                  x={i * slot + slot * 0.2}
                  y={Math.min(y(p.value), y(0))}
                  width={slot * 0.6}
                  height={Math.max(2, Math.abs(y(0) - y(p.value)))}
                  rx={Math.min(5, slot * 0.25)}
                  fill={p.phase ? phaseInk[p.phase] : colors.moss}
                  opacity={i === points.length - 1 ? 1 : 0.78}
                />
              ),
            )}
            {avg != null && <Line x1={0} x2={width} y1={y(avg)} y2={y(avg)} stroke={colors.roseInk} strokeWidth={1.5} strokeDasharray="4 4" opacity={0.7} />}
          </Svg>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Muted style={{ fontSize: 12 }}>{fmt(points[0].date, t('cycle.dates.shortDayMonth'))}</Muted>
        {avg != null && <Muted style={{ fontSize: 12, color: colors.roseInk }}>{t('cycle.body.average', { value: format(avg) })}</Muted>}
        <Muted style={{ fontSize: 12 }}>{fmt(points[points.length - 1].date, t('cycle.dates.shortDayMonth'))}</Muted>
      </View>
    </View>
  );
}
