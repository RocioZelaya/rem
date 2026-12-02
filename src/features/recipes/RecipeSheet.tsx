import { useState } from 'react';
import { View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { ChipOption, ChipRow, PhaseChips } from '@/components/Chip';
import { Field } from '@/components/Field';
import { confirm } from '@/components/sheets/dialogs';
import { EditButton, editGuard, useEditMode } from '@/components/sheets/edit';
import { useDirty, useDismissGuard } from '@/components/sheets/guard';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Label, Muted } from '@/components/Text';
import { recipes } from '@/db/recipes';
import { RECIPE_CATEGORIES } from '@/db/types';
import { t } from '@/i18n';
import { colors, fonts, type PhaseKey } from '@/theme/tokens';
import { categoryLabel } from './filter';

const categoryOptions = (): ChipOption<string>[] => RECIPE_CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) }));

const titleFrom = (list: string[]) => {
  const s = list.length > 1 ? t('cycle.recipes.listAnd', { rest: list.slice(0, -1).join(', '), last: list[list.length - 1] }) : list[0];
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function RecipeEditor({ id, phase: phaseParam }: { id?: string; phase?: PhaseKey }) {
  const { close } = useSheet();
  const [existing] = useState(() => (id ? recipes.get(id) : null));
  const [title, setTitle] = useState(existing?.title ?? '');
  const [ingredients, setIngredients] = useState(existing ? existing.ingredients.join('\n') : '');
  const [note, setNote] = useState(existing?.note ?? '');
  const [phase, setPhase] = useState<PhaseKey>(existing?.phase ?? phaseParam ?? 'folicular');
  const [category, setCategory] = useState(existing?.category ?? RECIPE_CATEGORIES[0]);
  const [favorite, setFavorite] = useState(!!existing?.favorite);
  const [error, setError] = useState<string | null>(null);
  const { editing, readOnly, startEditing, focusRef } = useEditMode(!!existing);

  const ingredientList = () => ingredients.split(/\n|\+|,/).map((s) => s.trim()).filter(Boolean);

  const save = () => {
    const list = ingredientList();
    if (!title.trim() && list.length === 0) return setError(t('cycle.recipes.needName'));
    recipes.save({
      id: existing?.id,
      title: title.trim() || titleFrom(list),
      ingredients: list,
      note: note.trim() || null,
      phase,
      category,
      favorite: favorite ? 1 : 0,
    });
    close();
  };

  // cerrar sin "guardar": con nombre o ingredientes se guarda sola; si no, se pregunta antes de descartar
  // (en una receta existente el corazón ya se guarda al tocarlo, así que no cuenta como cambio)
  const dirty = useDirty({ title, ingredients, note, phase, category, favorite: existing ? null : favorite });
  useDismissGuard(editGuard(editing, { dirty, save: title.trim() || ingredientList().length ? save : null, saved: t('cycle.recipes.saved') }));

  const remove = async () => {
    if (await confirm({ title: t('cycle.recipes.deleteTitle'), message: existing?.title, confirmLabel: t('common.delete'), destructive: true })) {
      recipes.remove(existing!.id);
      close();
    }
  };

  return (
    <SheetBody
      scroll
      title={existing ? t('cycle.recipes.title') : t('cycle.recipes.newTitle')}
      right={
        <View style={{ flexDirection: 'row' }}>
          <IconButton
            name={favorite ? 'heartFill' : 'heart'}
            label={favorite ? t('cycle.recipes.unfavorite') : t('cycle.recipes.favorite')}
            color={colors.rose}
            onPress={() => {
              setFavorite(!favorite);
              if (existing) recipes.toggleFavorite(existing.id, !favorite);
            }}
          />
          {existing && <IconButton name="trash" label={t('cycle.recipes.deleteA11y')} color={colors.clay} onPress={remove} />}
        </View>
      }
    >
      <Field ref={focusRef} readOnly={readOnly} label={t('common.name')} value={title} onChangeText={setTitle} placeholder={t('cycle.recipes.namePlaceholder')} />
      <Field
        readOnly={readOnly}
        label={t('cycle.recipes.ingredients')}
        value={ingredients}
        onChangeText={(v) => {
          setIngredients(v);
          setError(null);
        }}
        multiline
        placeholder={t('cycle.recipes.ingredientsPlaceholder')}
        style={{ minHeight: 120, fontFamily: fonts.bodySemi }}
      />
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
      <Field readOnly={readOnly} label={t('cycle.recipes.notes')} value={note} onChangeText={setNote} multiline placeholder={t('cycle.recipes.notesPlaceholder')} style={{ minHeight: 80 }} />
      <View style={{ gap: 8 }}>
        <Label>{t('cycle.recipes.phase')}</Label>
        <PhaseChips value={phase} onChange={(p) => p && setPhase(p)} readOnly={readOnly} />
      </View>
      <View style={{ gap: 8 }}>
        <Label>{t('cycle.recipes.kind')}</Label>
        <ChipRow small options={categoryOptions()} value={category} onChange={setCategory} readOnly={readOnly} />
      </View>
      {editing ? <Button label={t('common.save')} icon="check" onPress={save} /> : <EditButton onPress={startEditing} />}
    </SheetBody>
  );
}

export const openRecipeSheet = (opts: { id?: string; phase?: PhaseKey } = {}) => openSheet(() => <RecipeEditor {...opts} />);
