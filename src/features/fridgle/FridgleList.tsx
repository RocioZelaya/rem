import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { pickDate } from '@/components/DateTimeFields';
import { openMonthPicker } from '@/components/MonthPickerSheet';
import { Icon, type IconName } from '@/components/Icon';
import { EmptyState } from '@/components/Layout';
import { choose, notify } from '@/components/sheets/dialogs';
import { PaperCard } from '@/components/PaperCard';
import { Press } from '@/components/Press';
import { Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { fridgle } from '@/db/fridgle';
import { t } from '@/i18n';
import { fmt, fromKey, useToday } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';
import { poemLines, type FridgleDay } from './parse';
import { dayRange, firstSince, monthRange, nextSince, visibleDays, type FridgleRange } from './range';
import { safePush } from '@/lib/nav';

/** Inclinación chiquita y estable por palabra, como imanes puestos a mano */
const tilt = (seed: string) => {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return ((h % 7) - 3) * 0.6;
};

/** El poema como imanes de heladera sobre el papel */
export function Poem({ day, big }: { day: FridgleDay; big?: boolean }) {
  return (
    <View style={{ gap: big ? 8 : 6 }}>
      {poemLines(day.sentence).map((line, i) => (
        <View
          key={i}
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'flex-start',
            gap: 5,
            paddingLeft: Math.min(line.indent, 30) * (big ? 4 : 3),
          }}
        >
          {line.words.map((w, j) => (
            <Text
              key={j}
              style={{
                fontFamily: fonts.bodySemi,
                fontSize: big ? 16 : 14,
                color: colors.ink,
                backgroundColor: colors.white,
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderWidth: 1,
                borderColor: colors.line,
                transform: [{ rotate: `${tilt(`${day.dayKey}${i}${j}`)}deg` }],
                elevation: 1,
              }}
            >
              {w}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

/** Abre el juego: el de hoy, o el tablero de un día anterior */
export const openFridgle = (dayNumber?: number | null) =>
  safePush(dayNumber != null ? { pathname: '/fridgle', params: { day: String(dayNumber) } } : '/fridgle');

/** "guardar copia": comparte los poemas como archivo (los mismos datos que guarda el juego) */
async function backupPoems() {
  const file = new File(Paths.cache, 'fridgle-poemas.json');
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify(fridgle.raw()));
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: t('cycle.fridgle.backup'),
  });
}

/** "importar poemas": lee una copia hecha con "guardar copia" (no pisa los poemas que ya están) */
async function importPoems() {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
  });
  if (res.canceled) return;
  try {
    const n = fridgle.importJson(await new File(res.assets[0].uri).text());
    notify(t('cycle.fridgle.imported'), n ? t('cycle.fridgle.importedCount', { count: n }) : t('cycle.fridgle.nothingNew'));
  } catch (e) {
    notify(
      t('cycle.fridgle.cantRead'),
      e instanceof SyntaxError || (e instanceof Error && e.message === 'bad-format') ? t('cycle.fridgle.badFormat') : String(e),
    );
  }
}

/** Círculo crema con ícono (FRI-02: copia e importar, a la derecha de "hacer el de hoy") */
function CircleIcon({ name, label, onPress }: { name: IconName; label: string; onPress: () => void }) {
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={{
        width: 46,
        height: 46,
        borderRadius: 23,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.line,
      }}
    >
      <Icon name={name} color={colors.moss} size={21} />
    </Press>
  );
}

/** FRI-04: un mes (mes y año) o un rango desde–hasta */
async function pickFilter(today: string, current: FridgleRange | null, onPick: (r: FridgleRange) => void) {
  const how = await choose<'month' | 'range'>(t('cycle.fridgle.filter'), [
    { key: 'month', label: t('cycle.fridgle.filterMonth'), hint: t('cycle.fridgle.filterMonthHint'), icon: 'calendar' },
    { key: 'range', label: t('cycle.fridgle.filterRange'), hint: t('cycle.fridgle.filterRangeHint'), icon: 'calendar' },
  ]);
  if (how === 'month')
    openMonthPicker(fromKey(current?.from ?? today), fromKey(today), (d) => onPick(monthRange(d.getFullYear(), d.getMonth())), t('cycle.fridgle.filterMonth'));
  if (how === 'range')
    pickDate(current?.from ?? today, (from) => pickDate(from, (to) => onPick(dayRange(from, to)), t('cycle.fridgle.pickTo'), { minDate: from, maxDate: today }), t('cycle.fridgle.pickFrom'), {
      maxDate: today,
    });
}

const filterLabel = (r: FridgleRange) =>
  r.month
    ? fmt(r.from, t('cycle.fridgle.monthPattern'))
    : t('cycle.fridgle.rangeLabel', { from: fmt(r.from, t('cycle.fridgle.rangePattern')), to: fmt(r.to, t('cycle.fridgle.rangePattern')) });

/** Filtro "fridgle" de notas: el de hoy arriba y la historia de poemas (de a una semana, FRI-05) */
export function FridgleList() {
  const today = useToday();
  const all = useQuery(() => fridgle.list());
  const todays = all.find((d) => d.date === today);
  const [filter, setFilter] = useState<FridgleRange | null>(null);
  const [since, setSince] = useState(() => firstSince(today));
  const days = useMemo(() => visibleDays(all, filter, since), [all, filter, since]);
  const more = filter ? null : nextSince(since, all.map((d) => d.date));

  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {todays?.finalized ? (
          <Muted style={{ color: colors.moss, flex: 1 }}>{t('cycle.fridgle.todayDone')}</Muted>
        ) : (
          <Button
            label={todays ? t('cycle.fridgle.continueToday') : t('cycle.fridgle.playToday')}
            icon="play"
            style={{ flex: 1 }}
            onPress={() => openFridgle()}
          />
        )}
        {all.length > 0 && (
          <CircleIcon
            name="upload"
            label={t('cycle.fridgle.backup')}
            onPress={() => backupPoems().catch((e) => notify(t('cycle.fridgle.cantRead'), String(e)))}
          />
        )}
        <CircleIcon name="download" label={t('cycle.fridgle.importPoems')} onPress={importPoems} />
        {all.length > 0 && <CircleIcon name="calendar" label={t('cycle.fridgle.filter')} onPress={() => pickFilter(today, filter, setFilter)} />}
      </View>
      {filter && (
        <View style={{ flexDirection: 'row' }}>
          <Chip label={`${filterLabel(filter)}  ✕`} active small onPress={() => setFilter(null)} />
        </View>
      )}
      {all.length === 0 && <EmptyState title={t('cycle.fridgle.emptyTitle')} hint={t('cycle.fridgle.emptyHint')} />}
      {all.length > 0 && days.length === 0 && <Muted>{filter ? t('cycle.fridgle.noneInFilter') : t('cycle.fridgle.noneThisWeek')}</Muted>}
      {days.map((d) => (
        <Pressable
          key={d.dayKey}
          onPress={() => openFridgle(d.date === today ? null : d.dayNumber)}
          accessibilityRole="button"
          accessibilityLabel={t('cycle.fridgle.itemA11y', {
            date: d.date,
            sentence: d.sentence,
          })}
        >
          <PaperCard id={d.dayKey} paper="taped" tilt={false}>
            <Text
              style={{
                fontFamily: fonts.bodyBold,
                fontSize: 12,
                letterSpacing: 0.3,
                color: colors.clayInk,
                marginBottom: 10,
              }}
            >
              {fmt(d.date, t('cycle.dates.longDay')).toUpperCase()}
              {d.finalized ? '' : t('cycle.fridgle.unfinished')}
            </Text>
            <Poem day={d} />
          </PaperCard>
        </Pressable>
      ))}
      {more && <Button label={t('cycle.fridgle.loadMore')} tone="soft" icon="down" onPress={() => setSince(more)} />}
    </View>
  );
}
