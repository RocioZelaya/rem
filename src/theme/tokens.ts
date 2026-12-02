import { Easing } from 'react-native-reanimated';
import { t } from '@/i18n';

/** Paleta rem v2: papel crema, verde de hoja y rosa suave (ver el lienzo "rem v2" en Claude Design) */
export const colors = {
  paper: '#FBF7EC',
  card: '#FFFDF6',
  paperDeep: '#F3ECDC',
  line: '#E9E1CF',
  lineSoft: '#F0E9DA',

  sage: '#B8C9B0',
  sageWash: '#EEF3EA',
  sageLine: '#D3E0CC',
  moss: '#55704F',
  mossDeep: '#2F4630',

  blush: '#F6D7DC',
  blushDeep: '#EBB7C1',
  blushWash: '#FBEFF1',
  rose: '#C97A8B',
  roseInk: '#A4516A',

  clay: '#C9896B',
  clayInk: '#9A5A3E',
  ink: '#3E3A39',
  inkSoft: '#6E6664',
  inkFaint: '#B5ADA5',
  white: '#FFFFFF',
  /** sombra cálida de los botones */
  shadow: '#5A4A3A',
  /** fondo oscuro de stories y su editor (fotos, posts y reels van sobre papel, DIS-14) */
  viewer: '#1d1a19',
  scrim: 'rgba(62,58,57,0.28)',
} as const;

export type PhaseKey = 'menstrual' | 'folicular' | 'ovular' | 'lutea';

export const phaseColor: Record<PhaseKey, string> = {
  menstrual: '#F2CBD3',
  folicular: '#D3E0CC',
  ovular: '#D5E4ED',
  lutea: '#DDD3EA',
};

export const phaseInk: Record<PhaseKey, string> = {
  menstrual: '#8A3E57',
  folicular: '#3E5A3A',
  ovular: '#3C6175',
  lutea: '#5E4C7E',
};

/** Nombre visible de cada fase, en el idioma de la app (los textos están en src/i18n, cycle.phaseNames) */
export const phaseLabel: Record<PhaseKey, string> = {
  get menstrual() {
    return t('cycle.phaseNames.menstrual');
  },
  get folicular() {
    return t('cycle.phaseNames.folicular');
  },
  get ovular() {
    return t('cycle.phaseNames.ovular');
  },
  get lutea() {
    return t('cycle.phaseNames.lutea');
  },
};

/** Orden de los chips pedido: lútea, folicular, menstrual, ovular */
export const PHASE_CHIP_ORDER: PhaseKey[] = ['lutea', 'folicular', 'menstrual', 'ovular'];

export const fonts = {
  title: 'Quicksand_700Bold',
  titleSemi: 'Quicksand_600SemiBold',
  body: 'Nunito_400Regular',
  bodySemi: 'Nunito_600SemiBold',
  bodyBold: 'Nunito_700Bold',
} as const;

export const type = {
  screen: { fontFamily: fonts.title, fontSize: 30, lineHeight: 36 },
  hero: { fontFamily: fonts.title, fontSize: 28, lineHeight: 32 },
  card: { fontFamily: fonts.title, fontSize: 18, lineHeight: 23 },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21 },
  label: { fontFamily: fonts.bodyBold, fontSize: 12, letterSpacing: 0.3 },
} as const;

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32 } as const;
export const radius = { paper: 4, field: 12, photo: 16, card: 20, chip: 20, sheet: 26, round: 999 } as const;

export const motion = {
  // Sin rebote: los movimientos llegan y se quedan quietos
  springSoft: { damping: 26, stiffness: 220, overshootClamping: true },
  springPop: { damping: 26, stiffness: 300, overshootClamping: true },
  sheet: { duration: 260 },
  erase: { duration: 450, easing: Easing.out(Easing.cubic) },
  strike: { duration: 280, easing: Easing.out(Easing.quad) },
} as const;

/** Espacio que ocupan la tab bar y el FAB al pie de cada pantalla */
export const TAB_BAR_SPACE = 110;
