import { ReactNode, useMemo, useState } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { PaperStyle } from '@/db/types';
import { seeded } from '@/lib/random';
import { colors } from '@/theme/tokens';

/** Puntos de un borde irregular entre x0 y x1 a la altura y */
function jagged(rand: () => number, x0: number, x1: number, y: number, amp: number, step: number) {
  const pts: [number, number][] = [];
  for (let x = x0; x < x1; x += step) pts.push([x, y + (rand() - 0.5) * 2 * amp]);
  pts.push([x1, y]);
  return pts;
}

const toPath = (pts: [number, number][]) => pts.map(([x, y]) => `L ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

function shapePath(style: PaperStyle, w: number, h: number, rand: () => number) {
  if (style === 'torn') {
    // bordes superior e inferior rasgados, laterales rectos
    const top = jagged(rand, 0, w, 6, 3.5, 7);
    const bottom = jagged(rand, 0, w, h - 6, 4, 6).reverse();
    return `M 0 6 ${toPath(top)} ${toPath(bottom)} Z`;
  }
  const r = style === 'ruled' ? 4 : 2;
  return `M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`;
}

export function PaperCard({
  id,
  paper,
  tint = colors.card,
  children,
  style,
  tilt = true,
  lineGap = 22,
  lineStart = 38,
}: {
  id: string;
  paper: PaperStyle;
  tint?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  tilt?: boolean;
  /** Separación y primer renglón del papel rayado */
  lineGap?: number;
  lineStart?: number;
}) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const rotation = useMemo(() => {
    if (!tilt) return 0;
    const r = seeded(id)();
    return (r - 0.5) * 4;
  }, [id, tilt]);

  const art = useMemo(() => {
    const { w, h } = size;
    if (!w || !h) return null;
    const rand = seeded(id + paper);
    return { d: shapePath(paper, w, h, rand), w, h };
  }, [size, id, paper]);

  const padTop = paper === 'pinned' ? 22 : paper === 'taped' ? 20 : paper === 'torn' ? 16 : 14;

  return (
    <View
      style={[{ transform: [{ rotate: `${rotation}deg` }] }, style]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {art && (
        <Svg width={art.w + 6} height={art.h + 8} style={[StyleSheet.absoluteFill, { overflow: 'visible' }]} pointerEvents="none">
          <Defs>
            <LinearGradient id="shade" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.5} />
              <Stop offset="1" stopColor={colors.paperDeep} stopOpacity={0.35} />
            </LinearGradient>
          </Defs>
          {/* sombra suave */}
          <G transform="translate(2, 4)">
            <Path d={art.d} fill="#5A4A3A" opacity={0.1} />
          </G>
          <Path d={art.d} fill={tint} />
          <Path d={art.d} fill="url(#shade)" />

          {paper === 'ruled' && (
            <>
              {Array.from({ length: Math.max(0, Math.floor((art.h - lineStart) / lineGap) + 1) }, (_, i) => (
                <Line key={i} x1={0} x2={art.w} y1={lineStart + i * lineGap} y2={lineStart + i * lineGap} stroke="#DCE6EC" strokeWidth={1} />
              ))}
              <Line x1={22} x2={22} y1={0} y2={art.h} stroke={colors.rose} strokeWidth={1} opacity={0.6} />
            </>
          )}

          {paper === 'taped' && (
            <G transform={`rotate(${(seeded(id)() - 0.5) * 14}, ${art.w / 2}, 4)`}>
              <Rect x={art.w / 2 - 34} y={-8} width={68} height={22} fill={colors.blushDeep} opacity={0.7} />
              <Path
                d={`M ${art.w / 2 - 34} -8 l 3 3 l -3 3 l 3 3 l -3 3 l 3 3 l -3 3 l 3 3 M ${art.w / 2 + 34} -8 l -3 3 l 3 3 l -3 3 l 3 3 l -3 3 l 3 3 l -3 3`}
                stroke={colors.card}
                strokeWidth={1}
                fill="none"
              />
            </G>
          )}

          {paper === 'pinned' && (
            <G>
              <Ellipse cx={art.w / 2 + 3} cy={14} rx={7} ry={3} fill="#5A4A3A" opacity={0.15} />
              <Line x1={art.w / 2} y1={10} x2={art.w / 2 + 2} y2={16} stroke={colors.inkSoft} strokeWidth={1.5} />
              <Circle cx={art.w / 2} cy={8} r={7} fill={colors.clay} />
              <Circle cx={art.w / 2 - 2} cy={6} r={2.2} fill="#FFFFFF" opacity={0.6} />
            </G>
          )}
        </Svg>
      )}
      <View style={{ paddingTop: padTop, paddingBottom: 16, paddingLeft: paper === 'ruled' ? 30 : 14, paddingRight: 14 }}>
        {children}
      </View>
    </View>
  );
}
