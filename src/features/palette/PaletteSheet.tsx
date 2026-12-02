/* PAL-01..05: tocar "rem" en la agenda abre tu paleta de colores (la primera vez, elegirla).
   El ayudamemoria va en pestañas (combinar · ropa · maquillaje · pelo · evitar) y cada color abre su ficha */
import * as Haptics from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button } from '@/components/Button';
import { ChipRow, type ChipOption } from '@/components/Chip';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { SheetBody } from '@/components/sheets/SheetBody';
import { openSheet } from '@/components/sheets/store';
import { Muted, Title } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts, radius } from '@/theme/tokens';
import { EDGE, openColor } from './ColorSheet';
import {
  COMBO_FLEX, findSwatch, isLight, palettesOf, SEASON_SWATCHES, SEASONS,
  type AvoidSwatch, type Combo, type Palette, type PaletteId, type Season, type Swatch, type SwatchList,
} from './data';
import { getPalette, savePalette, swatchName } from './store';

const GAP = 10;

export const paletteName = (p: Palette) => t(`palette.subtypes.${p.id}.name`);
export const paletteTraits = (p: Palette) =>
  [t(`palette.traits.${p.traits.temp}`), t(`palette.traits.${p.traits.chroma}`), t(`palette.traits.${p.traits.contrast}`)].join(' · ');

/** Ancho de una columna de la grilla de colores dentro de la sheet */
function useCol(cols: number) {
  const { width } = useWindowDimensions();
  return Math.floor((width - 36 - GAP * (cols - 1)) / cols);
}

/* ---------- ayudamemoria ---------- */

type Tab = 'combine' | 'clothes' | 'makeup' | 'hair' | 'avoid';
const TABS: Tab[] = ['combine', 'clothes', 'makeup', 'hair', 'avoid'];

/** La tira de colores, como una carta de pinturería: los colores arriba y la base abajo */
function Strip({ p }: { p: Palette }) {
  return (
    <View style={styles.strip} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ flexDirection: 'row', height: 26 }}>
        {p.colors.map((s) => (
          <View key={s.hex} style={{ flex: 1, backgroundColor: s.hex }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', height: 9 }}>
        {p.neutrals.map((s) => (
          <View key={s.hex} style={{ flex: 1, backgroundColor: s.hex }} />
        ))}
      </View>
    </View>
  );
}

function SubHead({ children }: { children: string }) {
  return <Text style={styles.sub}>{children}</Text>;
}

function Name({ children, width }: { children: string; width: number }) {
  return (
    <Text numberOfLines={3} style={[styles.name, { width }]}>
      {children}
    </Text>
  );
}

/** Cada color se toca y abre su ficha (PAL-05) */
function Tap({ p, s, list, width, label, children }: { p: Palette; s: Swatch; list: SwatchList; width?: number; label?: string; children: ReactNode }) {
  return (
    <Press
      onPress={() => openColor(p, s, list)}
      accessibilityRole="button"
      accessibilityLabel={label ?? swatchName(s)}
      hitSlop={4}
      style={width ? { width } : undefined}
    >
      {children}
    </Press>
  );
}

/** Cuadrado de tela con su nombre abajo */
function Square({ p, s, list, width }: { p: Palette; s: Swatch; list: SwatchList; width: number }) {
  return (
    <Tap p={p} s={s} list={list} width={width}>
      <View style={{ gap: 6 }}>
        <View style={[styles.square, { width, height: Math.round(width * 0.82), backgroundColor: s.hex }]} />
        <Name width={width}>{swatchName(s)}</Name>
      </View>
    </Tap>
  );
}

function Grid({ p, list, cols }: { p: Palette; list: 'colors' | 'neutrals'; cols: number }) {
  const w = useCol(cols);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, rowGap: 14 }}>
      {p[list].map((s) => (
        <Square key={s.hex + s.es} p={p} s={s} list={list} width={w} />
      ))}
    </View>
  );
}

type Shape = 'dot' | 'strand' | 'metal';

/** Un color redondo (maquillaje), un mechón (pelo) o un metal con brillo */
function Dot({ p, s, list, shape, width }: { p: Palette; s: Swatch; list: SwatchList; shape: Shape; width: number }) {
  return (
    <Tap p={p} s={s} list={list} width={width}>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <View
          style={[
            styles.dot,
            shape === 'strand'
              ? { width: 36, height: 76, borderRadius: 18, borderTopLeftRadius: 5, borderTopRightRadius: 5 }
              : { width: 56, height: 56, borderRadius: 28 },
            { backgroundColor: s.hex },
          ]}
        >
          {shape === 'metal' && <View style={styles.shine} />}
        </View>
        <Name width={width}>{swatchName(s)}</Name>
      </View>
    </Tap>
  );
}

function Row({ p, list, shape }: { p: Palette; list: SwatchList; shape: Shape }) {
  // de a 3 por renglón (hay 2 o 3 de cada cosa): cuadrados grandes y la fila llena
  const w = useCol(3);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, rowGap: 14 }}>
      {p[list].map((s) => (
        <Dot key={s.hex + s.es} p={p} s={s} list={list} shape={shape} width={w} />
      ))}
    </View>
  );
}

/* --- combinar (PAL-04) --- */

/** Una combinación: barra de 3 bloques proporcionales; cada bloque abre la ficha de su color */
function ComboBar({ p, c }: { p: Palette; c: Combo }) {
  const parts = (['base', 'color', 'accent'] as const).map((k) => ({ k, found: findSwatch(p, c[k], k === 'base' ? 'neutrals' : 'colors') }));
  const name = (k: 'base' | 'color' | 'accent') => {
    const f = parts.find((x) => x.k === k)?.found;
    return f ? swatchName(f.s) : c[k];
  };
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.comboName} accessibilityLabel={t('palette.comboA11y', { name: swatchName(c), base: name('base'), color: name('color'), accent: name('accent') })}>
        {swatchName(c)}
      </Text>
      <View style={styles.bar}>
        {parts.map(({ k, found }) =>
          found ? (
            <Press
              key={k}
              onPress={() => openColor(p, found.s, found.list)}
              accessibilityRole="button"
              accessibilityLabel={swatchName(found.s)}
              style={{ flex: COMBO_FLEX[k], backgroundColor: c[k] }}
            />
          ) : (
            <View key={k} style={{ flex: COMBO_FLEX[k], backgroundColor: c[k] }} />
          ),
        )}
      </View>
    </View>
  );
}

function CombineTab({ p }: { p: Palette }) {
  return (
    <>
      <View style={{ gap: 4 }}>
        <View style={styles.legend}>
          <View style={styles.legendBar}>
            <View style={{ flex: COMBO_FLEX.base, backgroundColor: colors.inkFaint }} />
            <View style={{ flex: COMBO_FLEX.color, backgroundColor: colors.sage }} />
            <View style={{ flex: COMBO_FLEX.accent, backgroundColor: colors.rose }} />
          </View>
          <Text style={styles.sub}>{t('palette.comboLegend')}</Text>
        </View>
        <Muted style={styles.hint}>{t('palette.comboHint')}</Muted>
      </View>
      {p.combos.map((c) => (
        <ComboBar key={c.base + c.color + c.accent} p={p} c={c} />
      ))}
    </>
  );
}

/* --- evitar --- */

function AvoidRow({ p, s }: { p: Palette; s: AvoidSwatch }) {
  const instead = findSwatch(p, s.instead)?.s;
  return (
    <Tap p={p} s={s} list="avoid" label={t('palette.avoidA11y', { name: swatchName(s) })}>
      <View style={styles.avoidRow}>
        <View style={[styles.dot, { width: 48, height: 48, borderRadius: 24, backgroundColor: s.hex }]}>
          <View style={[styles.cross, { backgroundColor: isLight(s.hex) ? colors.inkSoft : colors.paper }]} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.avoidName}>{swatchName(s)}</Text>
          {instead && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={[styles.miniDot, { backgroundColor: instead.hex }]} />
              <Text style={styles.insteadText} numberOfLines={1}>
                {t('palette.insteadShort', { name: swatchName(instead) })}
              </Text>
            </View>
          )}
        </View>
        <Icon name="forward" size={16} color={colors.inkFaint} />
      </View>
    </Tap>
  );
}

function TabBody({ p, tab }: { p: Palette; tab: Tab }) {
  switch (tab) {
    case 'combine':
      return <CombineTab p={p} />;
    case 'clothes':
      return (
        <>
          <SubHead>{t('palette.colors')}</SubHead>
          <Grid p={p} list="colors" cols={4} />
          <SubHead>{t('palette.base')}</SubHead>
          <Grid p={p} list="neutrals" cols={5} />
        </>
      );
    case 'makeup':
      return (
        <>
          {(['lips', 'blush', 'eyes'] as const).map((k) => (
            <View key={k} style={{ gap: 8 }}>
              <SubHead>{t(`palette.${k}`)}</SubHead>
              <Row p={p} list={k} shape="dot" />
            </View>
          ))}
        </>
      );
    case 'hair':
      return (
        <>
          <SubHead>{t('palette.hair')}</SubHead>
          <Row p={p} list="hair" shape="strand" />
          <SubHead>{t('palette.metals')}</SubHead>
          <Row p={p} list="metals" shape="metal" />
        </>
      );
    case 'avoid':
      return (
        <>
          <Muted style={styles.hint}>{t('palette.avoidHint')}</Muted>
          {p.avoid.map((s) => (
            <AvoidRow key={s.hex} p={p} s={s} />
          ))}
        </>
      );
  }
}

function Cheatsheet({ p, onChange }: { p: Palette; onChange: () => void }) {
  const [tab, setTab] = useState<Tab>('combine');
  const { height } = useWindowDimensions();
  const options: ChipOption<Tab>[] = TABS.map((v) => ({ value: v, label: t(`palette.tabs.${v}`) }));
  return (
    <>
      <View style={{ gap: 2 }}>
        <Title variant="hero" style={{ fontSize: 26, lineHeight: 32 }}>
          {paletteName(p)}
        </Title>
        <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: colors.moss }}>{paletteTraits(p)}</Text>
      </View>
      <Strip p={p} />
      {/* la fila llega al borde de la sheet (DIS-11): la sheet tiene 18 de margen y la fila corre 16 */}
      <View style={{ marginHorizontal: -2 }}>
        <ChipRow scroll options={options} value={tab} onChange={setTab} />
      </View>
      {/* alto mínimo: al cambiar de pestaña la sheet no salta de tamaño */}
      <View style={{ gap: 14, minHeight: Math.round(height * 0.58) }}>
        <TabBody p={p} tab={tab} />
        {tab !== 'combine' && tab !== 'avoid' && <Muted style={styles.hint}>{t('palette.tapHint')}</Muted>}
      </View>
      <Button tone="soft" icon="repeat" label={t('palette.change')} onPress={onChange} style={{ marginTop: 6 }} />
    </>
  );
}

/* ---------- elegir la paleta ---------- */

function SeasonCard({ season, selected, onPress, width }: { season: Season; selected: boolean; onPress: () => void; width: number }) {
  const [a, b] = SEASON_SWATCHES[season];
  const name = t(`palette.seasons.${season}.name`);
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected }}
      style={[styles.card, { width }, selected && { borderColor: colors.moss }]}
    >
      <View style={{ flexDirection: 'row' }}>
        <View style={[styles.pick, { backgroundColor: a }]} />
        <View style={[styles.pick, { backgroundColor: b, marginLeft: -12 }]} />
      </View>
      <Title style={{ fontSize: 18, lineHeight: 23 }}>{name}</Title>
      <Muted>{t(`palette.seasons.${season}.hint`)}</Muted>
    </Press>
  );
}

function SubtypeCard({ p, selected, onPress }: { p: Palette; selected: boolean; onPress: () => void }) {
  const name = paletteName(p);
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected }}
      style={[styles.card, { gap: 10 }, selected && { borderColor: colors.moss }]}
    >
      <View style={[styles.strip, { flexDirection: 'row', height: 26, borderRadius: 10 }]}>
        {p.colors.map((s) => (
          <View key={s.hex} style={{ flex: 1, backgroundColor: s.hex }} />
        ))}
      </View>
      <View style={{ gap: 2 }}>
        <Title style={{ fontSize: 17, lineHeight: 22 }}>{name}</Title>
        <Muted>{t(`palette.subtypes.${p.id}.hint`)}</Muted>
      </View>
    </Press>
  );
}

function Picker({ current, onPick }: { current: Palette | null; onPick: (id: PaletteId) => void }) {
  const [season, setSeason] = useState<Season | null>(null);
  const w = useCol(2);
  if (!season) {
    return (
      <>
        <Muted style={{ fontSize: 14, lineHeight: 20 }}>{t('palette.pickIntro')}</Muted>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
          {SEASONS.map((s) => (
            <SeasonCard key={s} season={s} width={w} selected={current?.season === s} onPress={() => setSeason(s)} />
          ))}
        </View>
      </>
    );
  }
  return (
    <>
      <Press onPress={() => setSeason(null)} accessibilityRole="button" style={styles.back} hitSlop={8}>
        <Icon name="back" size={16} color={colors.moss} />
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.moss }}>{t('palette.back')}</Text>
      </Press>
      <View style={{ gap: 2 }}>
        <Title variant="hero" style={{ fontSize: 24, lineHeight: 30 }}>
          {t(`palette.seasons.${season}.name`)}
        </Title>
        <Muted style={{ fontSize: 14, lineHeight: 20 }}>{t('palette.subtypeIntro')}</Muted>
      </View>
      {palettesOf(season).map((p) => (
        <SubtypeCard key={p.id} p={p} selected={current?.id === p.id} onPress={() => onPick(p.id)} />
      ))}
    </>
  );
}

function PaletteSheet() {
  const [palette, setPalette] = useState(getPalette);
  const [picking, setPicking] = useState(() => !palette);
  const pick = (id: PaletteId) => {
    savePalette(id);
    void Haptics.selectionAsync();
    setPalette(getPalette());
    setPicking(false);
  };
  return (
    <SheetBody scroll title={picking ? t('palette.pickTitle') : undefined}>
      {picking || !palette ? <Picker current={palette} onPick={pick} /> : <Cheatsheet p={palette} onChange={() => setPicking(true)} />}
    </SheetBody>
  );
}

export const openPalette = () => openSheet(() => <PaletteSheet />);

const styles = StyleSheet.create({
  strip: { borderRadius: radius.field, overflow: 'hidden', borderWidth: 1, borderColor: EDGE },
  sub: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.inkSoft },
  hint: { fontSize: 14, lineHeight: 19 },
  name: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 16, color: colors.ink, textAlign: 'center' },
  square: { borderRadius: 14, borderWidth: 1, borderColor: EDGE },
  dot: { borderWidth: 1, borderColor: EDGE, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  shine: { position: 'absolute', top: 9, left: 11, width: 18, height: 10, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-30deg' }] },
  cross: { width: 64, height: 2, transform: [{ rotate: '-45deg' }] },
  comboName: { fontFamily: fonts.titleSemi, fontSize: 15, color: colors.ink },
  bar: { flexDirection: 'row', height: 50, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: EDGE },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  legendBar: { flexDirection: 'row', width: 54, height: 12, borderRadius: 4, overflow: 'hidden' },
  avoidRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: radius.field, borderWidth: 1, borderColor: colors.line, padding: 10 },
  avoidName: { fontFamily: fonts.titleSemi, fontSize: 16, color: colors.ink },
  miniDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: EDGE },
  insteadText: { fontFamily: fonts.body, fontSize: 14, color: colors.inkSoft, flexShrink: 1 },
  card: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1.5, borderColor: colors.line, padding: 14, gap: 8 },
  pick: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: colors.card },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
});
