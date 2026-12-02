import { View } from 'react-native';
import { Button } from '@/components/Button';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { daily } from '@/db/daily';
import { events } from '@/db/events';
import { fridgle } from '@/db/fridgle';
import { notes } from '@/db/notes';
import { Press } from '@/components/Press';
import { t } from '@/i18n';
import { fmt, useToday } from '@/lib/dates';
import type { NoteRow } from '@/db/types';
import { colors, fonts, phaseColor, phaseInk, phaseLabel } from '@/theme/tokens';
import { useCycle } from '../cycle/useCycle';
import { loadDayLog, openSymptomSheet } from '../cycle/SymptomSheet';
import { extraLabels, logLabels, signLabels } from '../cycle/symptoms';
import { riskLines } from '../cycle/risk';
import { signs } from '@/db/cycle';
import { EventLine } from './Agenda';
import { openEventSheet } from './EventSheet';
import { openNoteSheet } from '../notes/NoteSheet';
import { Poem } from '../fridgle/FridgleList';

/** Etiqueta del día: siempre en un renglón ("fase menstrual" y "ventana fértil" se partían en dos) */
function Tag({ text, bg, ink }: { text: string; bg: string; ink: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3, flexShrink: 0 }}>
      <Muted numberOfLines={1} style={{ color: ink, fontSize: 12, lineHeight: 16, flexShrink: 0 }}>
        {text}
      </Muted>
    </View>
  );
}

/** "✎ escribiste en el diario: título"; al tocarla se abre la entrada */
function JournalLine({ n, faded }: { n: NoteRow; faded?: boolean }) {
  return (
    <Press onPress={() => openNoteSheet({ id: n.id })} accessibilityRole="button">
      <Muted style={{ color: n.kind === 'dream' ? colors.roseInk : colors.moss, opacity: faded ? 0.75 : 1 }}>
        {n.kind === 'dream' ? t('money.calendar.dream') : t('money.calendar.journal')}
        {n.title ? `: ${n.title}` : ''}
      </Muted>
    </Press>
  );
}

/** El mismo día del año pasado (un 29 de febrero cae en el 28) */
const yearBefore = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(y - 1, m, 0).getDate();
  return `${y - 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};

/** Detalle de un día: se abre manteniendo apretado el día en el calendario */
function DayDetail({ date }: { date: string }) {
  const { close } = useSheet();
  const list = useQuery(() => events.between(date, date), [date]);
  const groups = useQuery(() => daily.forDay(date), [date]);
  const { marksFor, prediction, risk } = useCycle();
  const mark = marksFor(date, date)[date];
  const entries = groups.flatMap((g) => g.entries);
  const journal = useQuery(() => notes.journalOn(date), [date]);
  const yearAgo = useQuery(() => notes.journalOn(yearBefore(date)), [date]);
  const poem = useQuery(() => fridgle.on(date), [date]);
  const today = useToday();
  const symptomLabels = useQuery(() => logLabels(loadDayLog(date), true), [date]);
  // relaciones, test de embarazo, anticonceptivos y alteraciones: lo anotado en rem y lo que vino de Flo o Health Connect
  const moreLabels = useQuery(() => [...extraLabels(loadDayLog(date)), ...signLabels(signs.importedExtras(date))], [date]);
  // aviso de embarazo en los días del ciclo actual (FAS-16)
  const inCycle = !!prediction && date >= prediction.lastStart && (date <= today || date < prediction.projectedNext);
  const warnings = inCycle ? riskLines(risk) : [];
  const positive = inCycle && prediction?.paused ? t('cycle.risk.positive', { date: fmt(prediction.paused, t('cycle.dates.dayMonth')) }) : null;

  return (
    <SheetBody title={fmt(date, t('money.patterns.dayLong'))}>
      {mark && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {mark.phase && <Tag text={t('money.calendar.phase', { phase: phaseLabel[mark.phase] })} bg={phaseColor[mark.phase]} ink={phaseInk[mark.phase]} />}
          {mark.period && (
            <Tag text={mark.period === 'logged' ? t('money.calendar.period') : mark.period === 'late' ? t('money.calendar.periodLate') : t('money.calendar.periodExpected')} bg={colors.blush} ink={colors.roseInk} />
          )}
          {mark.ovulation && <Tag text={t('money.calendar.ovulation')} bg={phaseColor.ovular} ink={phaseInk.ovular} />}
          {mark.fertile && !mark.ovulation && <Tag text={t('money.calendar.fertile')} bg={colors.sageWash} ink={colors.mossDeep} />}
        </View>
      )}
      {symptomLabels.length > 0 && (
        <Muted style={{ color: colors.roseInk }}>{t('money.calendar.symptoms', { list: symptomLabels.join(', ') })}</Muted>
      )}
      {moreLabels.length > 0 && <Muted style={{ color: colors.roseInk }}>{t('cycle.day.more', { list: moreLabels.join(', ') })}</Muted>}
      {[positive, ...warnings].filter(Boolean).map((w) => (
        <Muted key={w} style={{ color: colors.roseInk, fontFamily: fonts.bodySemi }}>
          {w}
        </Muted>
      ))}
      <View style={{ gap: 8 }}>
        {list.length === 0 ? <Muted style={{ fontSize: 15 }}>{t('money.calendar.noEvents')}</Muted> : list.map((e) => <EventLine key={e.id} e={e} />)}
      </View>
      {entries.length > 0 && (
        <Muted>{t('money.calendar.dailiesDone', { done: entries.filter((e) => e.done).length, total: entries.length })}</Muted>
      )}
      {journal.map((n) => (
        <JournalLine key={n.id} n={n} />
      ))}
      {yearAgo.length > 0 && (
        <View style={{ gap: 4 }}>
          <Muted style={{ fontSize: 12, color: colors.inkFaint }}>{t('money.calendar.yearAgo')}</Muted>
          {yearAgo.map((n) => (
            <JournalLine key={n.id} n={n} faded />
          ))}
        </View>
      )}
      {poem && poem.sentence ? (
        <View style={{ gap: 6 }}>
          <Muted style={{ color: colors.clayInk }}>{t('money.calendar.fridgle')}</Muted>
          <Poem day={poem} />
        </View>
      ) : null}
      {date <= today && (
        <Button
          label={t('money.calendar.logSymptoms')}
          tone="soft"
          icon="heart"
          onPress={() => {
            // NAV-05: primero se cierra esta
            close();
            openSymptomSheet(date, today);
          }}
        />
      )}
      <Button
        label={t('money.calendar.addToDay')}
        icon="plus"
        onPress={() => {
          close();
          openEventSheet({ date });
        }}
      />
    </SheetBody>
  );
}

export const openDaySheet = (date: string) => openSheet(() => <DayDetail date={date} />);
