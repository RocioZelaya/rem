import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { Chip, ChipOption, ChipRow } from '@/components/Chip';
import { dateLabel, PickerButton, pickDate } from '@/components/DateTimeFields';
import { Field } from '@/components/Field';
import { Toggle } from '@/components/Layout';
import { PaperCard } from '@/components/PaperCard';
import { RecurrencePicker } from '@/components/RecurrencePicker';
import { choose, confirm } from '@/components/sheets/dialogs';
import { EditButton, editGuard, useEditMode } from '@/components/sheets/edit';
import { useDirty, useDismissGuard } from '@/components/sheets/guard';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Label, Muted, Title } from '@/components/Text';
import { offerUndo } from '@/components/UndoToast';
import { notes } from '@/db/notes';
import { t } from '@/i18n';
import { PAPER_STYLES, type NoteKind, type PaperStyle } from '@/db/types';
import { dayKey, fmt } from '@/lib/dates';
import { describe, EVERY_DAY, parseRule, type Rule } from '@/lib/recurrence';
import { useNotePhase } from '@/features/cycle/useCycle';
import { colors, fonts, phaseLabel, type PhaseKey } from '@/theme/tokens';
import { openRecipeSheet } from '../recipes/RecipeSheet';

const PAPER_OPTIONS = (): ChipOption<PaperStyle>[] => [
  { value: 'taped', label: t('notes.paper.taped'), color: colors.blushDeep, ink: colors.roseInk },
  { value: 'ruled', label: t('notes.paper.ruled'), color: colors.blushDeep, ink: colors.roseInk },
  { value: 'pinned', label: t('notes.paper.pinned'), color: colors.blushDeep, ink: colors.roseInk },
  { value: 'torn', label: t('notes.paper.torn'), color: colors.blushDeep, ink: colors.roseInk },
];

/** El diario siempre va en papel rayado y los sueños con cinta */
const JOURNAL_PAPER: Partial<Record<NoteKind, PaperStyle>> = { diary: 'ruled', dream: 'taped' };

interface Item {
  key: string;
  id?: string;
  text: string;
  done: boolean;
  /** Frecuencia propia; null = la de la checklist */
  rule: Rule | null;
  /** Desde cuándo corre su frecuencia propia (YYYY-MM-DD) */
  ruleStart: string | null;
}

let draftKey = 0;
const newItem = (): Item => ({ key: `new-${draftKey++}`, text: '', done: false, rule: null, ruleStart: null });

function ItemLine({
  item,
  pinned,
  listRule,
  start,
  onChange,
  onRemove,
  onSubmit,
  autoFocus,
  onToggle,
  readOnly,
}: {
  item: Item;
  pinned: boolean;
  listRule: Rule;
  start: string;
  onChange: (patch: Partial<Item>) => void;
  onRemove: () => void;
  onSubmit: () => void;
  autoFocus?: boolean;
  onToggle: () => void;
  readOnly: boolean;
}) {
  const [editingRule, setEditingRule] = useState(false);
  if (readOnly && !item.text.trim()) return null;
  return (
    <View style={{ gap: 4 }}>
      {/* los ítems largos bajan de renglón: la casilla y la cruz quedan en el primero */}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', minHeight: 40, gap: 8, paddingTop: 2 }}>
        <Pressable
          onPress={onToggle}
          hitSlop={10}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: item.done }}
          accessibilityLabel={item.text || t('notes.editor.itemA11y')}
          style={{
            width: 20,
            height: 20,
            marginTop: 8,
            borderRadius: 5,
            borderWidth: 1.5,
            borderColor: item.done ? colors.moss : colors.sage,
            backgroundColor: item.done ? colors.moss : 'transparent',
          }}
        />
        <Field
          bare
          value={item.text}
          readOnly={readOnly}
          onChangeText={(t) => onChange({ text: t })}
          placeholder={t('notes.editor.itemPlaceholder')}
          onSubmitEditing={onSubmit}
          submitBehavior="submit"
          autoFocus={autoFocus}
          multiline
          scrollEnabled={false}
          style={{ flex: 1, paddingVertical: 8, lineHeight: 22, textDecorationLine: item.done ? 'line-through' : 'none', color: item.done ? colors.inkSoft : colors.ink }}
        />
        {!readOnly && <IconButton name="close" size={16} label={t('notes.editor.removeItem')} color={colors.inkSoft} onPress={onRemove} />}
      </View>
      {pinned && (!readOnly || item.rule) && (
        <View style={{ marginLeft: 28, gap: 8 }}>
          <View style={{ alignSelf: 'flex-start' }}>
            <Chip
              small
              label={item.rule ? describe(item.rule, start) : t('notes.editor.likeList')}
              active={!!item.rule || editingRule}
              disabled={readOnly}
              onPress={() => setEditingRule((v) => !v)}
            />
          </View>
          {editingRule && !readOnly && (
            <View style={{ gap: 8 }}>
              <RecurrencePicker
                label={t('notes.editor.itemFreq')}
                allowNone={false}
                rule={item.rule ?? listRule}
                start={item.ruleStart ?? start}
                onChange={(r) => onChange({ rule: r, ruleStart: item.ruleStart ?? start })}
              />
              {item.rule && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <Chip
                    small
                    label={t('notes.editor.since', { date: fmt(item.ruleStart ?? start, t('notes.editor.sinceDate')) })}
                    onPress={() => pickDate(item.ruleStart ?? start, (d) => onChange({ ruleStart: d }), t('notes.editor.sinceWhen'))}
                  />
                  <Chip small label={t('notes.editor.useListFreq')} onPress={() => onChange({ rule: null, ruleStart: null })} />
                </View>
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function NoteEditor({ id, kind: kindParam, inPhases: inPhasesParam }: { id?: string; kind?: NoteKind; inPhases?: boolean }) {
  const { close } = useSheet();
  const [existing] = useState(() => (id ? notes.get(id) : null));
  const kind: NoteKind = existing?.kind ?? kindParam ?? 'note';
  const isJournal = kind === 'diary' || kind === 'dream';
  const today = dayKey(new Date());

  const [title, setTitle] = useState(existing?.title ?? '');
  const [body, setBody] = useState(existing?.body ?? '');
  // NOT-09: la fase sale sola del día en que se escribió; acá solo se elige si se muestra en fases (apagado por defecto)
  const [inPhases, setInPhases] = useState(existing ? !!existing.in_phases : !!inPhasesParam);
  const [paper, setPaper] = useState<PaperStyle>(
    JOURNAL_PAPER[kind] ?? existing?.paper_style ?? PAPER_STYLES[Math.floor(Math.random() * PAPER_STYLES.length)],
  );
  const [items, setItems] = useState<Item[]>(() =>
    existing
      ? notes.items(existing.id).map((i) => ({
          key: i.id,
          id: i.id,
          text: i.text,
          done: !!i.done,
          rule: i.rule ? parseRule(i.rule) : null,
          ruleStart: i.rule_start ?? null,
        }))
      : [newItem()],
  );
  const [pinned, setPinned] = useState(!!existing?.pinned_daily);
  const [rule, setRule] = useState<Rule>(existing?.rule ? parseRule(existing.rule) : EVERY_DAY);
  const [entryDate, setEntryDate] = useState(existing?.entry_date ?? today);
  const [lucid, setLucid] = useState(!!existing?.lucid);
  const [ruleStart, setRuleStart] = useState(existing?.rule_start ?? today);
  const { editing, readOnly, startEditing, focusRef } = useEditMode(!!existing);
  const phaseOf = useNotePhase();
  const [createdAt] = useState(() => existing?.created_at ?? Date.now());
  const phase = phaseOf({ kind, entry_date: isJournal ? entryDate : null, created_at: createdAt });

  // Enter en un ítem agrega otro debajo y le pasa el foco; con el campo de varios renglones Android
  // puede mandar dos "submit" seguidos: el segundo se ignora
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const lastSubmit = useRef(0);
  const addAfter = (idx: number) => {
    const now = Date.now();
    if (now - lastSubmit.current < 400) return;
    lastSubmit.current = now;
    const it = newItem();
    setFocusKey(it.key);
    setItems((l) => [...l.slice(0, idx + 1), it, ...l.slice(idx + 1)]);
  };
  const setItem = (key: string, patch: Partial<Item>) => setItems((l) => l.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  // tildar un ítem que ya está guardado se guarda al instante, también sin "editar" (DIS-13)
  const toggleItem = (it: Item) => {
    if (it.id) notes.toggleItem(it.id, !it.done);
    setItem(it.key, { done: !it.done });
  };

  const cleanItems = () =>
    items
      .filter((i) => i.text.trim())
      .map((i) => ({
        id: i.id,
        text: i.text.trim(),
        done: i.done,
        rule: pinned ? i.rule : null,
        ruleStart: i.rule ? (i.ruleStart ?? ruleStart) : ruleStart,
      }));
  const hasContent = !!title.trim() || !!body.trim() || cleanItems().length > 0;

  const save = () => {
    const clean = cleanItems();
    if (!hasContent) return close();
    notes.save(
      {
        id: existing?.id,
        kind,
        title: title.trim(),
        body: kind === 'checklist' ? '' : body,
        inPhases,
        paper_style: paper,
        pinned: kind === 'checklist' && pinned ? { rule, start: ruleStart } : null,
        entry_date: isJournal ? entryDate : null,
        lucid: kind === 'dream' && lucid,
      },
      kind === 'checklist' ? clean : undefined,
    );
    close();
  };

  // si se cierra sin "guardar": con algo escrito se guarda solo; vacía, se pregunta antes de descartar
  // lo tildado de un ítem guardado ya está en la base: no cuenta como cambio
  const draftItems = items.map((i) => ({ ...i, done: i.id ? null : i.done }));
  const dirty = useDirty({ title, body, inPhases, paper, items: draftItems, pinned, rule, entryDate, lucid, ruleStart });
  useDismissGuard(editGuard(editing, { dirty, save: hasContent ? save : null, saved: t(`notes.saved.${kind}`) }));

  const remove = async () => {
    if (await confirm({ title: t('notes.editor.removeTitle'), message: t('notes.editor.removeMessage'), confirmLabel: t('common.delete'), destructive: true })) {
      offerUndo(t('notes.editor.removed'), notes.remove(existing!.id));
      close();
    }
  };

  return (
    <SheetBody
      scroll
      title={t(`notes.kindTitle.${kind}`)}
      right={existing && <IconButton name="trash" label={t('common.Delete')} color={colors.clay} onPress={remove} />}
    >
      {isJournal && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <PickerButton label={t('common.day')} value={dateLabel(entryDate)} readOnly={readOnly} onPress={() => pickDate(entryDate, setEntryDate)} />
        </View>
      )}

      <PaperCard id={existing?.id ?? 'draft'} paper={paper} tilt={false} lineGap={28} lineStart={56}>
        <Field
          ref={kind === 'checklist' ? focusRef : undefined}
          bare
          readOnly={readOnly}
          value={title}
          onChangeText={setTitle}
          placeholder={isJournal ? t('notes.editor.titleOptional') : t('notes.editor.title')}
          autoFocus={!existing && !isJournal}
          style={{ fontFamily: fonts.title, fontSize: 20, marginBottom: 4 }}
        />
        {kind === 'checklist' ? (
          <View style={{ minHeight: 150 }}>
            {items.map((it, idx) => (
              <ItemLine
                key={it.key}
                item={it}
                pinned={pinned}
                listRule={rule}
                start={ruleStart}
                readOnly={readOnly}
                onToggle={() => toggleItem(it)}
                onChange={(patch) => setItem(it.key, patch)}
                onRemove={() => setItems((l) => l.filter((i) => i.key !== it.key))}
                onSubmit={() => addAfter(idx)}
                autoFocus={it.key === focusKey}
              />
            ))}
            {!readOnly && (
              <Pressable
                onPress={() => setItems((l) => [...l, newItem()])}
                accessibilityRole="button"
                style={{ minHeight: 40, justifyContent: 'center' }}
              >
                <Text style={{ fontFamily: fonts.title, fontSize: 14, color: colors.moss }}>{t('notes.editor.addItem')}</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <Field
            ref={focusRef}
            bare
            readOnly={readOnly}
            value={body}
            onChangeText={setBody}
            placeholder={kind === 'dream' ? t('notes.editor.dreamPlaceholder') : kind === 'diary' ? t('notes.editor.diaryPlaceholder') : t('notes.editor.notePlaceholder')}
            autoFocus={!existing && isJournal}
            multiline
            style={{ fontSize: 16, lineHeight: 28, minHeight: 200, textAlignVertical: 'top' }}
          />
        )}
      </PaperCard>

      {kind === 'checklist' && (!readOnly || pinned) && (
        <View
          style={{ backgroundColor: colors.sageWash, borderWidth: 1, borderColor: colors.sageLine, borderRadius: 16, padding: 14, gap: 12 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Title style={{ fontSize: 16 }}>{readOnly ? t('notes.editor.pinnedTitle') : t('notes.editor.pinTitle')}</Title>
              {!readOnly && <Muted style={{ color: colors.moss }}>{t('notes.editor.pinHint')}</Muted>}
            </View>
            {!readOnly && <Toggle label={t('notes.editor.pinToggle')} value={pinned} onChange={setPinned} />}
          </View>
          {pinned && (
            <RecurrencePicker label={t('notes.editor.listFreq')} allowNone={false} rule={rule} onChange={setRule} start={ruleStart} readOnly={readOnly} />
          )}
          {pinned && (
            <View style={{ alignSelf: 'flex-start' }}>
              <Chip
                small
                label={t('notes.editor.since', { date: fmt(ruleStart, t('notes.editor.sinceDate')) })}
                disabled={readOnly}
                onPress={() => pickDate(ruleStart, setRuleStart, t('notes.editor.pinnedSince'))}
              />
            </View>
          )}
        </View>
      )}

      {kind === 'dream' && (!readOnly || lucid) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Muted style={{ fontSize: 15, color: colors.ink }}>{t('notes.editor.lucidLabel')}</Muted>
          <Toggle label={t('notes.editor.lucidToggle')} value={lucid} onChange={setLucid} disabled={readOnly} />
        </View>
      )}

      {(!readOnly || inPhases) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Muted style={{ fontSize: 15, color: colors.ink }}>{t('notes.editor.inPhasesLabel')}</Muted>
            <Muted>{phase ? t('notes.editor.inPhasesHint', { phase: phaseLabel[phase] }) : t('notes.editor.inPhasesNoPhase')}</Muted>
          </View>
          <Toggle label={t('notes.editor.inPhasesToggle')} value={inPhases} onChange={setInPhases} disabled={readOnly} />
        </View>
      )}
      {!isJournal && (
        <View style={{ gap: 8 }}>
          <Label>{t('notes.editor.paper')}</Label>
          <ChipRow small options={PAPER_OPTIONS()} value={paper} onChange={setPaper} readOnly={readOnly} />
        </View>
      )}
      {editing ? <Button label={t('common.save')} icon="check" onPress={save} /> : <EditButton onPress={startEditing} />}
    </SheetBody>
  );
}

export const openNoteSheet = (opts: { id?: string; kind?: NoteKind; inPhases?: boolean } = {}) => openSheet(() => <NoteEditor {...opts} />);

type AddKind = NoteKind | 'recipe';

/** "¿Qué querés agregar?": nota, checklist, diario, sueño y, desde Fases, receta (con la fase elegida) */
export async function addSomething(phase?: PhaseKey, withRecipe = false) {
  const pick = await choose<AddKind>(withRecipe ? t('notes.add.whatAdd') : t('notes.add.whatNote'), [
    ...(withRecipe ? [{ key: 'recipe' as const, label: t('notes.add.recipe'), hint: t('notes.add.recipeHint'), icon: 'heart' as const }] : []),
    { key: 'note', label: t('notes.add.note'), hint: t('notes.add.noteHint'), icon: 'note' },
    { key: 'checklist', label: t('notes.add.checklist'), hint: t('notes.add.checklistHint'), icon: 'check' },
    ...(withRecipe
      ? []
      : [
          { key: 'diary' as const, label: t('notes.add.diary'), hint: t('notes.add.diaryHint'), icon: 'calendar' as const },
          { key: 'dream' as const, label: t('notes.add.dream'), hint: t('notes.add.dreamHint'), icon: 'moon' as const },
        ]),
  ]);
  if (pick === 'recipe') openRecipeSheet({ phase });
  // desde fases, lo nuevo ya se muestra ahí (en la fase del día de hoy, NOT-09)
  else if (pick) openNoteSheet({ kind: pick, inPhases: withRecipe });
}
