import Svg, { Circle, Path } from 'react-native-svg';
import { colors } from '@/theme/tokens';

export type IconName =
  | 'calendar'
  | 'bell'
  | 'moon'
  | 'note'
  | 'gear'
  | 'plus'
  | 'check'
  | 'heart'
  | 'heartFill'
  | 'drop'
  | 'dropFill'
  | 'flower'
  | 'leaf'
  | 'back'
  | 'forward'
  | 'coins'
  | 'book'
  | 'send'
  | 'reply'
  | 'sliders'
  | 'filter'
  | 'up'
  | 'down'
  | 'search'
  | 'repeat'
  | 'trash'
  | 'close'
  | 'lock'
  | 'play'
  | 'sync'
  | 'eye'
  | 'eyeOff'
  | 'camera'
  | 'bookmark'
  | 'bookmarkFill'
  | 'pause'
  | 'volume'
  | 'volumeOff'
  | 'expand'
  | 'smile'
  | 'pulse'
  | 'link'
  | 'pet'
  | 'upload'
  | 'download'
  | 'pencil';

const P: Record<IconName, string> = {
  calendar: 'M5 7h14v12H5zM5 11h14M9 4v4M15 4v4',
  moon: 'M16 4a8 8 0 1 0 4 12A6.5 6.5 0 0 1 16 4z',
  note: 'M6 4h9l3 3v13H6zM15 4v3h3M9 11h6M9 14h6M9 17h4',
  gear: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7',
  heart: 'M12 19s-7-4.3-7-9.5A4 4 0 0 1 12 7a4 4 0 0 1 7 2.5C19 14.7 12 19 12 19z',
  heartFill: 'M12 19s-7-4.3-7-9.5A4 4 0 0 1 12 7a4 4 0 0 1 7 2.5C19 14.7 12 19 12 19z',
  drop: 'M12 4c3 4 5 6.6 5 9.5a5 5 0 0 1-10 0C7 10.6 9 8 12 4z',
  dropFill: 'M12 4c3 4 5 6.6 5 9.5a5 5 0 0 1-10 0C7 10.6 9 8 12 4z',
  flower:
    'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12 10c-1-3 0-5 0-5s1 2 0 5zM14 12c3-1 5 0 5 0s-2 1-5 0zM12 14c1 3 0 5 0 5s-1-2 0-5zM10 12c-3 1-5 0-5 0s2-1 5 0z',
  leaf: 'M5 19c0-8 5-13 14-14-1 9-6 14-14 14zM5 19l8-8',
  back: 'M15 5l-7 7 7 7',
  forward: 'M9 5l7 7-7 7',
  coins: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM14.5 9.5c-.4-.9-1.3-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.2 0-2.1-.6-2.5-1.5M12 6.5v1.5M12 16v1.5',
  book: 'M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5zM5 20.5A2.5 2.5 0 0 0 7.5 21H19M9 7h6',
  send: 'M5 12h12M13 6l6 6-6 6',
  reply: 'M4 5h16v10H9l-5 4z',
  sliders: 'M5 7h9M18 7h1M5 17h3M12 17h7M14 5v4M8 15v4',
  // embudo: filtros de lecturas (KIN-09), distinto de "secciones"
  filter: 'M4 6h16l-6 7v5l-4 2v-7z',
  up: 'M5 15l7-7 7 7',
  down: 'M5 9l7 7 7-7',
  search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM20 20l-4.5-4.5',
  repeat: 'M5 12a7 7 0 0 1 12-5l2 2M19 5v4h-4M19 12a7 7 0 0 1-12 5l-2-2M5 19v-4h4',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5',
  close: 'M6 6l12 12M18 6L6 18',
  lock: 'M7 11h10v8H7zM9 11V8a3 3 0 0 1 6 0v3',
  play: 'M8 5l11 7-11 7z',
  sync: 'M5 12a7 7 0 0 1 12-5l2 2M19 5v4h-4M19 12a7 7 0 0 1-12 5l-2-2M5 19v-4h4',
  eye: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  eyeOff: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM4 20L20 4',
  camera: 'M4 8h3.5L9 6h6l1.5 2H20v11H4zM12 10.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  bookmark: 'M7 4h10v16l-5-4-5 4z',
  bookmarkFill: 'M7 4h10v16l-5-4-5 4z',
  pause: 'M9 6v12M15 6v12',
  volume: 'M4 10h3l5-4v12l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11',
  volumeOff: 'M4 10h3l5-4v12l-5-4H4zM16 10l5 5M21 10l-5 5',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  smile: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9 10h.01M15 10h.01M8.5 14a4 4 0 0 0 7 0',
  pulse: 'M3 12h4l2-5 4 10 2-5h6',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  // la mascotita: bollito con bracitos, patitas y ojitos
  upload: 'M12 15V4M7 9l5-5 5 5M5 15v4h14v-4',
  download: 'M12 4v11M7 10l5 5 5-5M5 15v4h14v-4',
  pencil: 'M15 5l4 4M4 20l1-5L16 4l4 4L9 19z',
  pet: 'M7 11a5 5 0 0 1 10 0v5H7zM4.5 13H7M17 13h2.5M9.5 16v3M14.5 16v3M10 10.5h.01M14 10.5h.01',
};

const FILLED: Partial<Record<IconName, boolean>> = { heartFill: true, dropFill: true, play: true, bookmarkFill: true };

export function Icon({ name, size = 22, color = colors.ink, stroke = 1.7 }: {
  name: IconName;
  size?: number;
  color?: string;
  stroke?: number;
}) {
  const filled = FILLED[name];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d={P[name]}
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={filled ? color : 'none'}
      />
      {name === 'flower' && <Circle cx={12} cy={12} r={1.2} fill={color} />}
    </Svg>
  );
}
