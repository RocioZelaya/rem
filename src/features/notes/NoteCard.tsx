import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { PaperCard } from '@/components/PaperCard';
import { useQuery } from '@/db';
import { notes } from '@/db/notes';
import type { NoteRow, Recipe } from '@/db/types';
import { t } from '@/i18n';
import { fmt } from '@/lib/dates';
import { describe, parseRule } from '@/lib/recurrence';
import { colors, fonts, phaseColor, phaseInk, phaseLabel, type PhaseKey } from '@/theme/tokens';
import { HiddenContent, HideToggle } from './HideToggle';

/** Alto fijo: la grilla reordenable alinea las tarjetas por filas */
export const CARD_HEIGHT = 168;

function Tag({ text, bg, ink }: { text: string; bg: string; ink: string }) {
  return (
    <View style={{ alignSelf: 'flex-start', backgroundColor: bg, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 1 }}>
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, color: ink }}>{text}</Text>
    </View>
  );
}

const PhaseTag = ({ phase }: { phase: PhaseKey }) => <Tag text={phaseLabel[phase]} bg={phaseColor[phase]} ink={phaseInk[phase]} />;

/** Preview corta: título + primeras palabras, o primeros ítems si es checklist */
/** `eye` reemplaza al ojito cuando la tarjeta está adentro de algo que captura los toques (la grilla que se arrastra) */
/** `phase`: la fase calculada (NOT-09); la etiqueta sale solo si la nota se muestra en fases */
export function NoteCard({ note, eye, phase }: { note: NoteRow; eye?: ReactNode; phase?: PhaseKey | null }) {
  // se relee al tildar un ítem desde la sheet en solo lectura (DIS-13), que no toca la nota
  const items = useQuery(() => (note.kind === 'checklist' ? notes.items(note.id) : []), [note.id, note.kind]);
  const preview = note.body.replace(/\s+/g, ' ').trim();
  const hidden = !!note.hidden;
  const journal = note.kind === 'diary' || note.kind === 'dream';
  const fallback =
    journal && note.entry_date
      ? fmt(note.entry_date, t('notes.journal.dateFormat'))
      : note.kind === 'checklist'
        ? t('notes.card.checklistUntitled')
        : t('notes.card.untitled');
  return (
    <PaperCard id={note.id} paper={note.paper_style} style={{ height: CARD_HEIGHT }}>
      <View style={{ height: CARD_HEIGHT - 40, justifyContent: 'space-between' }}>
        {/* lo que no entra se corta abajo: los ítems largos ocupan dos renglones */}
        <View style={{ gap: 4, flexShrink: 1, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
            <Text style={{ flex: 1, fontFamily: fonts.title, fontSize: 16, lineHeight: 20, color: colors.ink }} numberOfLines={2}>
              {note.title || fallback}
            </Text>
            <View style={{ marginTop: -6, marginRight: -6 }}>{eye ?? <HideToggle note={note} />}</View>
          </View>
          {hidden && <HiddenContent />}
          {!hidden && note.kind !== 'checklist' && !!preview && (
            <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.inkSoft }} numberOfLines={4}>
              {preview}
            </Text>
          )}
          {!hidden &&
            note.kind === 'checklist' &&
            items.slice(0, 3).map((it) => (
              <Text
                key={it.id}
                numberOfLines={2}
                style={{
                  fontFamily: fonts.body,
                  fontSize: 13,
                  lineHeight: 19,
                  color: it.done ? colors.inkSoft : colors.ink,
                  textDecorationLine: it.done ? 'line-through' : 'none',
                }}
              >
                {it.done ? '☑' : '☐'} {it.text}
              </Text>
            ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {!!note.in_phases && phase && <PhaseTag phase={phase} />}
          {!!note.pinned_daily && (
            <Tag
              text={t('notes.card.pinned', {
                freq: items.some((i) => i.rule) ? t('notes.card.severalFreqs') : describe(parseRule(note.rule), note.rule_start ?? '').split(':')[0],
              })}
              bg={colors.sageWash}
              ink={colors.mossDeep}
            />
          )}
        </View>
      </View>
    </PaperCard>
  );
}

export function RecipeCard({ recipe }: { recipe: Recipe }) {
  return (
    <PaperCard id={recipe.id} paper="taped" style={{ height: CARD_HEIGHT }}>
      <View style={{ gap: 4 }}>
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 0.3, color: phaseInk[recipe.phase] }}>
          {recipe.category.toUpperCase()}
          {recipe.favorite ? '  ♥' : ''}
        </Text>
        <Text style={{ fontFamily: fonts.title, fontSize: 15, lineHeight: 19, color: colors.ink }} numberOfLines={3}>
          {recipe.title}
        </Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.inkSoft }} numberOfLines={1}>
          {t('notes.card.ingredients', { count: recipe.ingredients.length })}
        </Text>
      </View>
    </PaperCard>
  );
}
