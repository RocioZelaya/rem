import { t } from '@/i18n';
import { fonts } from '@/theme/tokens';

/** Un texto pegado sobre la foto de la story (posición en puntos del lienzo, centro del texto) */
export interface StoryText {
  id: string;
  text: string;
  x: number;
  y: number;
  scale: number;
  /** radianes */
  rotation: number;
  color: string;
  style: StoryTextStyle;
  /** Fuente elegida; los textos viejos (sin fuente) usan la de su estilo */
  font?: StoryFont;
  align: 'center' | 'left' | 'right';
}

export type StoryTextStyle = 'clasico' | 'redondo' | 'fondo' | 'neon';

/** Los estilos (efectos) de letra, como los de Instagram; la fuente se elige aparte */
export const TEXT_STYLES: { key: StoryTextStyle; readonly label: string }[] = (['clasico', 'redondo', 'fondo', 'neon'] as const).map((key) => ({
  key,
  /** se lee en el idioma de la app al mostrarlo */
  get label() {
    return t(`x.story.styles.${key}`);
  },
}));

export type StoryFont = 'nunito' | 'quicksand' | 'maquina' | 'elegante' | 'revista' | 'fuerte' | 'gordita' | 'mano' | 'fibron';

/** Las fuentes del editor (además del estilo): las de rem y las que se sumaron en v3.12 */
const FONT_FAMILIES: Record<StoryFont, string> = {
  nunito: fonts.bodyBold,
  quicksand: fonts.title,
  maquina: 'CourierPrime_700Bold',
  elegante: 'PlayfairDisplay_700Bold',
  revista: 'AbrilFatface_400Regular',
  fuerte: 'BebasNeue_400Regular',
  gordita: 'Fredoka_600SemiBold',
  mano: 'Caveat_700Bold',
  fibron: 'PermanentMarker_400Regular',
};

export const TEXT_FONTS: { key: StoryFont; readonly label: string; family: string }[] = (Object.keys(FONT_FAMILIES) as StoryFont[]).map((key) => ({
  key,
  family: FONT_FAMILIES[key],
  /** se lee en el idioma de la app al mostrarlo */
  get label() {
    return t(`x.story.fonts.${key}`);
  },
}));

/** La fuente de un texto: la elegida o, si es de antes, la que traía su estilo */
export function fontOf(t: Pick<StoryText, 'style' | 'font'>): StoryFont {
  return t.font ?? (t.style === 'redondo' || t.style === 'neon' ? 'quicksand' : 'nunito');
}

export const TEXT_COLORS = ['#FFFFFF', '#3E3A39', '#C97A8B', '#F6D7DC', '#55704F', '#B8C9B0', '#D5E4ED', '#DDD3EA', '#F4D35E', '#E07A5F'];

/** Tamaño de letra base (antes de agrandar con los dedos) */
export const BASE_SIZE = 30;

/** Color de la letra que se lee sobre un fondo de este color */
export function contrastOn(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  // luminancia percibida
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#3E3A39' : '#FFFFFF';
}

/** Estilo de RN para un texto según su estilo y color (el fondo va en la caja que lo envuelve) */
export function textLook(t: Pick<StoryText, 'style' | 'color' | 'align' | 'font'>) {
  const fontFamily = TEXT_FONTS.find((f) => f.key === fontOf(t))!.family;
  // Caveat es chiquita: se agranda para que ocupe parecido a las demás
  const size = fontOf(t) === 'mano' ? BASE_SIZE * 1.2 : BASE_SIZE;
  const base = { fontSize: size, lineHeight: size * 1.25, textAlign: t.align, fontFamily } as const;
  switch (t.style) {
    case 'redondo':
      return { text: { ...base, color: t.color }, box: null };
    case 'fondo':
      return {
        text: { ...base, color: contrastOn(t.color) },
        box: { backgroundColor: t.color, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
      };
    case 'neon':
      return {
        text: { ...base, color: '#FFFFFF', textShadowColor: t.color, textShadowRadius: 14, textShadowOffset: { width: 0, height: 0 } },
        box: null,
      };
    default:
      return {
        text: { ...base, color: t.color, textShadowColor: 'rgba(0,0,0,0.25)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } },
        box: null,
      };
  }
}

/** Un texto está debajo del punto (px, py) del lienzo? Tiene en cuenta giro y escala, con margen para el dedo */
export function hitsText(px: number, py: number, b: { x: number; y: number; w: number; h: number; scale: number; rotation: number }, slop = 20): boolean {
  'worklet';
  const dx = px - b.x;
  const dy = py - b.y;
  const cos = Math.cos(-b.rotation);
  const sin = Math.sin(-b.rotation);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= (b.w * b.scale) / 2 + slop && Math.abs(ly) <= (b.h * b.scale) / 2 + slop;
}

/** Siguiente alineación al tocar el botón */
export const nextAlign = (a: StoryText['align']): StoryText['align'] => (a === 'center' ? 'left' : a === 'left' ? 'right' : 'center');
