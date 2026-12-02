import { useRef } from 'react';
import { Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { captureRef } from 'react-native-view-shot';
import { toast } from '@/components/UndoToast';
import { t } from '@/i18n';
import { dayKey, fmt } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';
import { money } from './balances';
import type { ShareDetail, ShareLine } from './shareDetail';

/** Papel crema de la tarjeta (diseño A, "lista simple") */
const CREAM = '#FFFDF6';

const signed = (n: number) => (n > 0 ? `+${money(n)}` : money(n));

const lineText = (l: ShareLine) =>
  `${l.kind === 'expense' ? l.title : l.toMe ? t('money.group.sharePaidMe') : t('money.group.sharePaidThem')} · ${fmt(l.date, t('money.patterns.dayShort'))}`;

function Line({ text, amount }: { text: string; amount?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, paddingLeft: 20 }}>
      <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 12.5, color: colors.inkSoft }} numberOfLines={1}>
        {text}
      </Text>
      {amount !== undefined && <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12.5, color: colors.inkSoft }}>{signed(amount)}</Text>}
    </View>
  );
}

/** La tarjeta "quién me debe" (GM-17), con de dónde sale cada monto */
function Card({ title, detail, nameOf, colorOf }: { title: string; detail: ShareDetail; nameOf: (id: string) => string; colorOf: (id: string) => string }) {
  return (
    <View style={{ width: 360, backgroundColor: CREAM, padding: 22, gap: 14 }}>
      <View style={{ gap: 2 }}>
        <Text style={{ fontFamily: fonts.title, fontSize: 22, color: colors.ink }}>{title}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.inkSoft }}>
          {t('money.group.shareTitle')} · {fmt(dayKey(new Date()), t('money.group.shareDate'))}
        </Text>
      </View>
      {detail.entries.map((e) => (
        <View key={e.person} style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colorOf(e.person) }} />
            <Text style={{ flex: 1, fontFamily: fonts.bodyBold, fontSize: 16, color: colors.ink }}>{nameOf(e.person)}</Text>
            <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: colors.ink }}>{money(e.amount)}</Text>
          </View>
          {e.lines.map((l, i) => (
            <Line key={i} text={lineText(l)} amount={l.amount} />
          ))}
          {e.more > 0 && <Line text={t('money.group.shareMore', { n: e.more })} />}
          {Math.round(e.crossed * 100) !== 0 && <Line text={t('money.group.shareCrossed')} amount={e.crossed} />}
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 }}>
        <Text style={{ flex: 1, fontFamily: fonts.titleSemi, fontSize: 15, color: colors.ink }}>{t('money.group.shareTotal')}</Text>
        <Text style={{ fontFamily: fonts.title, fontSize: 18, color: colors.mossDeep }}>{money(detail.total)}</Text>
      </View>
      <Text style={{ alignSelf: 'flex-end', fontFamily: fonts.titleSemi, fontSize: 11, color: colors.roseInk }}>{t('money.group.shareBrand')}</Text>
    </View>
  );
}

/**
 * Dibuja la tarjeta fuera de la pantalla, la saca como PNG y la copia al portapapeles (nunca a la galería
 * ni a "compartir"). Al terminar llama a `onDone` para que se desmonte.
 */
export function ShareCapture(props: { title: string; detail: ShareDetail; nameOf: (id: string) => string; colorOf: (id: string) => string; onDone: () => void }) {
  const ref = useRef<View>(null);
  const started = useRef(false);
  const capture = async () => {
    if (started.current) return;
    started.current = true;
    try {
      // un cuadro más para que termine de dibujar antes de sacar la foto
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const b64 = await captureRef(ref, { result: 'base64', format: 'png' });
      await Clipboard.setImageAsync(b64);
      toast(t('money.group.copied'));
    } catch {
      toast(t('money.group.copyFailed'));
    } finally {
      props.onDone();
    }
  };
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: -10000, top: 0 }}>
      <View ref={ref} collapsable={false} onLayout={capture}>
        <Card title={props.title} detail={props.detail} nameOf={props.nameOf} colorOf={props.colorOf} />
      </View>
    </View>
  );
}
