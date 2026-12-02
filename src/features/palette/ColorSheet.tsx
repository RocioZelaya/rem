/* PAL-05: ficha de un color: muestra grande, nombre, hex, sección, "combina con" e idea de uso
   (o, si es para evitar, por qué y qué usar en su lugar) */
import { StyleSheet, Text, View } from 'react-native';
import { SheetBody } from '@/components/sheets/SheetBody';
import { openSheet } from '@/components/sheets/store';
import { Body, Title } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts, radius } from '@/theme/tokens';
import { COMBO_FLEX, combosWith, goesWith, insteadOf, isLight, usageKey, type AvoidSwatch, type Palette, type Swatch, type SwatchList } from './data';
import { swatchName } from './store';

export const EDGE = 'rgba(62,58,57,0.10)';

function Heading({ children }: { children: string }) {
  return <Text style={styles.heading}>{children}</Text>;
}

/** Dos colores juntos (este y su compañero): se ve cómo quedan */
function Pair({ main, other }: { main: string; other: Swatch }) {
  return (
    <View style={{ flex: 1, gap: 6 }} accessible accessibilityLabel={swatchName(other)}>
      <View style={[styles.pair]}>
        <View style={{ flex: 1, backgroundColor: main }} />
        <View style={{ flex: 2, backgroundColor: other.hex }} />
      </View>
      <Text numberOfLines={2} style={styles.pairName}>
        {swatchName(other)}
      </Text>
    </View>
  );
}

function ColorSheet({ p, s, list }: { p: Palette; s: Swatch; list: SwatchList }) {
  const avoid = list === 'avoid' ? (s as AvoidSwatch) : null;
  const instead = avoid ? insteadOf(p, avoid) : null;
  const combos = avoid ? [] : combosWith(p, s.hex);
  const partners = avoid ? [] : goesWith(p, s.hex);
  return (
    <SheetBody scroll>
      <View style={[styles.big, { backgroundColor: s.hex }]}>
        {avoid && <View style={[styles.cross, { backgroundColor: isLight(s.hex) ? colors.inkSoft : colors.paper }]} />}
      </View>
      <View style={{ gap: 2 }}>
        <Title variant="hero" style={{ fontSize: 26, lineHeight: 32 }}>
          {swatchName(s)}
        </Title>
        <Text style={styles.meta}>
          {t(`palette.sections.${list}`)} · {s.hex}
        </Text>
      </View>

      {avoid ? (
        <>
          <View style={{ gap: 6 }}>
            <Heading>{t('palette.whyAvoid')}</Heading>
            <Body style={styles.text}>{t(`palette.why.${avoid.why}`)}</Body>
          </View>
          {instead && (
            <View style={{ gap: 8 }}>
              <Heading>{t('palette.instead')}</Heading>
              <View style={styles.insteadRow} accessible accessibilityLabel={t('palette.insteadShort', { name: swatchName(instead) })}>
                <View style={[styles.insteadDot, { backgroundColor: instead.hex }]} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={styles.insteadName}>{swatchName(instead)}</Text>
                  <Text style={styles.meta}>{instead.hex}</Text>
                </View>
              </View>
            </View>
          )}
        </>
      ) : (
        <>
          <View style={{ gap: 8 }}>
            <Heading>{t('palette.goesWith')}</Heading>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {partners.map((o) => (
                <Pair key={o.hex} main={s.hex} other={o} />
              ))}
            </View>
          </View>
          <View style={{ gap: 6 }}>
            <Heading>{t('palette.howToUse')}</Heading>
            <Body style={styles.text}>{t(`palette.use.${usageKey(list as Exclude<SwatchList, 'avoid'>, s.hex)}`)}</Body>
          </View>
          {combos.length > 0 && (
            <View style={{ gap: 10 }}>
              <Heading>{t('palette.inCombos')}</Heading>
              {combos.map((c) => (
                <View key={c.base + c.color + c.accent} style={{ gap: 4 }}>
                  <Text style={styles.comboName}>{swatchName(c)}</Text>
                  <View style={styles.miniBar}>
                    {(['base', 'color', 'accent'] as const).map((k) => (
                      <View key={k} style={{ flex: COMBO_FLEX[k], backgroundColor: c[k] }} />
                    ))}
                  </View>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </SheetBody>
  );
}

export const openColor = (p: Palette, s: Swatch, list: SwatchList) => openSheet(() => <ColorSheet p={p} s={s} list={list} />);

const styles = StyleSheet.create({
  big: { height: 120, borderRadius: radius.card, borderWidth: 1, borderColor: EDGE, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  cross: { width: 150, height: 3, transform: [{ rotate: '-20deg' }] },
  meta: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.inkSoft },
  heading: { fontFamily: fonts.title, fontSize: 16, color: colors.moss },
  text: { fontSize: 15, lineHeight: 21 },
  pair: { flexDirection: 'row', height: 52, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: EDGE },
  pairName: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 16, color: colors.ink, textAlign: 'center' },
  insteadRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: radius.field, borderWidth: 1, borderColor: colors.line, padding: 10 },
  insteadDot: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: EDGE },
  insteadName: { fontFamily: fonts.titleSemi, fontSize: 16, color: colors.ink },
  comboName: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.ink },
  miniBar: { flexDirection: 'row', height: 22, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: EDGE },
});
