import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedRef } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Sortable from 'react-native-sortables';
import { Fab } from '@/components/Button';
import { ChipOption, ChipRow } from '@/components/Chip';
import { Field } from '@/components/Field';
import { EmptyState, ScreenBg, ScreenHeader } from '@/components/Layout';
import { Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { notes } from '@/db/notes';
import type { NoteKind, NoteRow } from '@/db/types';
import { FridgleList } from '@/features/fridgle/FridgleList';
import { EyeIcon, toggleHidden } from '@/features/notes/HideToggle';
import { JournalEntry, JournalList } from '@/features/notes/JournalList';
import { NoteCard } from '@/features/notes/NoteCard';
import { useNotePhase } from '@/features/cycle/useCycle';
import { addSomething, openNoteSheet } from '@/features/notes/NoteSheet';
import { searchNotes } from '@/features/notes/search';
import { mergeOrder } from '@/lib/order';
import { colors, phaseColor, phaseInk, TAB_BAR_SPACE } from '@/theme/tokens';
import { useTabTop } from '@/lib/useTabTop';
import { Pet } from '@/features/pet/Pet';
import { useSwipeChips } from '@/features/nav/swipe';
import { t } from '@/i18n';

type Filter = 'all' | NoteKind | 'fridgle';

const FILTERS: ChipOption<Filter>[] = [
  { value: 'all', label: t('notes.filters.all') },
  { value: 'note', label: t('notes.filters.note'), color: colors.blushDeep, ink: colors.roseInk },
  { value: 'checklist', label: t('notes.filters.checklist'), color: phaseColor.ovular, ink: phaseInk.ovular },
  { value: 'diary', label: t('notes.filters.diary'), color: colors.sage, ink: colors.mossDeep },
  { value: 'dream', label: t('notes.filters.dream'), color: phaseColor.lutea, ink: phaseInk.lutea },
  { value: 'fridgle', label: 'fridgle', color: colors.clay, ink: colors.clayInk },
];

/** Resultados del buscador: papelitos de a dos y después las entradas de diario y sueños */
function SearchResults({ query }: { query: string }) {
  const data = useQuery(() => ({ list: notes.all(), items: notes.allItems() }));
  const found = useMemo(() => searchNotes(data.list, data.items, query), [data, query]);
  const phaseOf = useNotePhase();
  const papers = found.filter((n) => n.kind === 'note' || n.kind === 'checklist');
  const journal = found.filter((n) => n.kind === 'diary' || n.kind === 'dream');
  if (!found.length) return <EmptyState title={t('notes.screen.noResults', { query: query.trim() })} hint={t('notes.screen.noResultsHint')} />;
  return (
    <View style={{ gap: 18 }}>
      {papers.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 16 }}>
          {papers.map((n) => (
            <Pressable
              key={n.id}
              onPress={() => openNoteSheet({ id: n.id })}
              accessibilityRole="button"
              accessibilityLabel={n.title || t('notes.screen.noteA11y')}
              style={{ width: '48%' }}
            >
              <NoteCard note={n} phase={phaseOf(n)} />
            </Pressable>
          ))}
        </View>
      )}
      {journal.map((n) => (
        <JournalEntry key={n.id} note={n} />
      ))}
    </View>
  );
}

export default function NotesScreen() {
  const phaseOf = useNotePhase();
  const insets = useSafeAreaInsets();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  useTabTop(() => scrollRef.current?.scrollTo({ y: 0, animated: true }));
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const searching = useMemo(() => query.trim().length > 0, [query]);
  // deslizar recorre los filtros y en el borde cambia de sección; buscando, los chips no se ven (NAV-07)
  useSwipeChips(FILTERS, filter, setFilter, !searching);
  const list = useQuery(() => (filter === 'fridgle' ? [] : notes.list(filter === 'all' ? undefined : filter)), [filter]);

  const onReorder = (ordered: NoteRow[]) => {
    const visible = ordered.map((n) => n.id);
    const allIds =
      filter === 'all'
        ? visible
        : mergeOrder(
            notes.list().map((n) => n.id),
            visible,
          );
    notes.reorder(allIds);
  };

  return (
    <ScreenBg>
      <Animated.ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + TAB_BAR_SPACE + 70, gap: 14 }}
      >
        <ScreenHeader title={t('notes.screen.title')} pet={<Pet scene="notas" />} />
        <Field
          bare
          value={query}
          onChangeText={setQuery}
          placeholder={t('notes.screen.search')}
          returnKeyType="search"
          autoCorrect={false}
          style={{ backgroundColor: colors.paperDeep, borderRadius: 14, paddingHorizontal: 14, minHeight: 42 }}
        />
        {/* una línea deslizable (DIS-11, NOT-01); los chips deciden el toque en nativo, así no se corren al scrollear */}
        {!searching && <ChipRow scroll options={FILTERS} value={filter} onChange={setFilter} />}
        {searching ? (
          <SearchResults query={query} />
        ) : filter === 'fridgle' ? (
          <FridgleList />
        ) : filter === 'diary' || filter === 'dream' ? (
          <JournalList entries={list} kind={filter} />
        ) : list.length === 0 ? (
          <EmptyState title={t('notes.screen.empty')} hint={t('notes.screen.emptyHint')} />
        ) : (
          <View style={{ gap: 6 }}>
            <Muted>{t('notes.screen.reorderHint')}</Muted>
            <Sortable.Grid
              data={list}
              columns={2}
              rowGap={16}
              columnGap={14}
              keyExtractor={(n) => n.id}
              scrollableRef={scrollRef}
              dragActivationDelay={300}
              activeItemScale={1.02}
              inactiveItemOpacity={0.6}
              onDragStart={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)}
              onDragEnd={({ data }) => onReorder(data)}
              renderItem={({ item }) => (
                <Sortable.Touchable
                  onTap={() => openNoteSheet({ id: item.id })}
                  accessibilityRole="button"
                  accessibilityLabel={item.title || t('notes.screen.noteA11y')}
                >
                  <NoteCard
                    note={item}
                    phase={phaseOf(item)}
                    eye={
                      <Sortable.Touchable
                        onTap={() => toggleHidden(item)}
                        accessibilityRole="button"
                        accessibilityLabel={item.hidden ? t('notes.hide.show') : t('notes.hide.hide')}
                      >
                        <EyeIcon hidden={!!item.hidden} />
                      </Sortable.Touchable>
                    }
                  />
                </Sortable.Touchable>
              )}
            />
          </View>
        )}
      </Animated.ScrollView>
      {/* en fridgle no hay "+": se juega con "hacer el de hoy" (FRI-01) */}
      {filter !== 'fridgle' && (
        <Fab
          label={t('notes.screen.fab')}
          onPress={() => (filter === 'diary' || filter === 'dream' ? openNoteSheet({ kind: filter }) : addSomething())}
        />
      )}
    </ScreenBg>
  );
}
