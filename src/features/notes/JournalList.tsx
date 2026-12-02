import { memo, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { EmptyState } from '@/components/Layout';
import { PaperCard } from '@/components/PaperCard';
import { Muted } from '@/components/Text';
import { sameValue } from '@/db';
import type { NoteRow } from '@/db/types';
import { t } from '@/i18n';
import { fmt } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';
import { HiddenContent, HideToggle } from './HideToggle';
import { openNoteSheet } from './NoteSheet';

const PREVIEW_LINES = 6;
/** Entradas que se dibujan de entrada; el resto llega de a tandas sin trabar el cambio de vista (GEN-06) */
const FIRST_BATCH = 10;
const BATCH = 20;

/** Una entrada; solo se redibuja si cambió ella (no cuando cambia otra de la lista) */
export const JournalEntry = memo(function JournalEntry({ note }: { note: NoteRow }) {
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  const date = note.entry_date ?? '';
  return (
    <Pressable onPress={() => openNoteSheet({ id: note.id })} accessibilityRole="button" accessibilityLabel={t('notes.journal.entryA11y', { date })}>
      <PaperCard id={note.id} paper={note.paper_style} tilt={false} lineGap={24} lineStart={70}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text
            style={{
              flex: 1,
              fontFamily: fonts.bodyBold,
              fontSize: 12,
              letterSpacing: 0.3,
              color: note.kind === 'dream' ? colors.roseInk : colors.moss,
            }}
          >
            {date ? fmt(date, t('notes.journal.dateFormat')).toUpperCase() : ''}
            {note.lucid ? t('notes.journal.lucid') : ''}
          </Text>
          <HideToggle note={note} />
        </View>
        {!!note.title && <Text style={{ fontFamily: fonts.title, fontSize: 18, color: colors.ink, marginTop: 4 }}>{note.title}</Text>}
        {note.hidden ? (
          <HiddenContent />
        ) : (
          <Text
            style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 24, color: colors.ink, marginTop: 4 }}
            numberOfLines={expanded ? undefined : PREVIEW_LINES}
            onTextLayout={(e) => !expanded && setLong(e.nativeEvent.lines.length >= PREVIEW_LINES)}
          >
            {note.body}
          </Text>
        )}
        {long && !note.hidden && (
          <Pressable onPress={() => setExpanded((v) => !v)} hitSlop={8} accessibilityRole="button">
            <Muted style={{ color: colors.moss, marginTop: 4 }}>{expanded ? t('notes.journal.less') : t('notes.journal.more')}</Muted>
          </Pressable>
        )}
      </PaperCard>
    </Pressable>
  );
}, (a, b) => sameValue(a.note, b.note));

/** Diario o diario de sueños: lista cronológica, la entrada más nueva arriba */
export function JournalList({ entries, kind }: { entries: NoteRow[]; kind: 'diary' | 'dream' }) {
  const [shown, setShown] = useState(FIRST_BATCH);
  useEffect(() => {
    if (shown >= entries.length) return;
    const timer = setTimeout(() => setShown((n) => n + BATCH), 32);
    return () => clearTimeout(timer);
  }, [shown, entries.length]);
  if (entries.length === 0) {
    return (
      <EmptyState
        title={kind === 'dream' ? t('notes.journal.emptyDream') : t('notes.journal.emptyDiary')}
        hint={kind === 'dream' ? t('notes.journal.emptyDreamHint') : t('notes.journal.emptyDiaryHint')}
      />
    );
  }
  return (
    <View style={{ gap: 18 }}>
      {entries.slice(0, shown).map((n) => (
        <JournalEntry key={n.id} note={n} />
      ))}
    </View>
  );
}
