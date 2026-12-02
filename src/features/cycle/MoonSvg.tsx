import Svg, { Circle, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg';
import { colors } from '@/theme/tokens';
import { MoonInfo, SYNODIC } from './moon';

/**
 * Luna dibujada en vivo según la fase. Fondo transparente.
 * En el hemisferio sur (Argentina) la luna creciente se ilumina del lado izquierdo.
 */
export function MoonSvg({ info, size = 240, hemisphere = 'south', opacity = 0.75 }: {
  info: MoonInfo;
  size?: number;
  hemisphere?: 'north' | 'south';
  opacity?: number;
}) {
  const pad = size * 0.14;
  const r = (size - pad * 2) / 2;
  const c = size / 2;
  const k = Math.cos((2 * Math.PI * info.age) / SYNODIC); // 1 = nueva, -1 = llena
  const rx = Math.abs(k) * r;
  // Parte iluminada dibujada del lado derecho; se espeja según fase y hemisferio
  const sweep = k > 0 ? 0 : 1;
  const lit = `M ${c} ${c - r} A ${r} ${r} 0 0 1 ${c} ${c + r} A ${rx} ${r} 0 0 ${sweep} ${c} ${c - r} Z`;
  const litOnRight = info.waxing === (hemisphere === 'north');
  const flip = litOnRight ? undefined : `translate(${size}, 0) scale(-1, 1)`;

  return (
    <Svg width={size} height={size} opacity={opacity}>
      <Defs>
        <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
          <Stop offset="0.55" stopColor={colors.blushDeep} stopOpacity={0.55} />
          <Stop offset="1" stopColor={colors.blush} stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id="surface" cx="40%" cy="38%" r="70%">
          <Stop offset="0" stopColor="#FFFDF8" />
          <Stop offset="1" stopColor={colors.paperDeep} />
        </RadialGradient>
      </Defs>
      <Circle cx={c} cy={c} r={c} fill="url(#glow)" opacity={0.3 + info.illumination * 0.7} />
      {/* lado oscuro, apenas visible */}
      <Circle cx={c} cy={c} r={r} fill={colors.ink} opacity={0.1} />
      <Circle cx={c} cy={c} r={r} fill="none" stroke={colors.card} strokeOpacity={0.5} strokeWidth={1} />
      <G transform={flip}>
        <Path d={lit} fill="url(#surface)" />
      </G>
      {/* cráteres suaves */}
      <G opacity={0.18 * info.illumination + 0.05}>
        <Circle cx={c - r * 0.3} cy={c - r * 0.25} r={r * 0.13} fill={colors.sage} />
        <Circle cx={c + r * 0.28} cy={c + r * 0.1} r={r * 0.09} fill={colors.sage} />
        <Circle cx={c - r * 0.05} cy={c + r * 0.42} r={r * 0.11} fill={colors.sage} />
        <Circle cx={c + r * 0.4} cy={c - r * 0.45} r={r * 0.06} fill={colors.sage} />
      </G>
    </Svg>
  );
}
