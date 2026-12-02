import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { ChipRow } from '@/components/Chip';
import { Field } from '@/components/Field';
import { Toggle } from '@/components/Layout';
import { confirm } from '@/components/sheets/dialogs';
import { EditButton, editGuard, useEditMode } from '@/components/sheets/edit';
import { useDirty, useDismissGuard } from '@/components/sheets/guard';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Body, Label, Muted } from '@/components/Text';
import { offerUndo } from '@/components/UndoToast';
import { useQuery } from '@/db';
import { fixed } from '@/db/fixed';
import { groups } from '@/db/girlmath';
import { amountInput, parseMoney } from '@/features/girlmath/balances';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';
import { dropPayment } from './pay';
import { appLabel, PAY_APPS } from './payApps';
import { SplitFields, useSplit } from '@/features/girlmath/SplitEditor';
import type { SplitKind } from '@/db/girlmath';
import { FREQS, type Freq } from './period';

const NO_GROUP = '';
/** un fijo que varía no se divide por montos: no se sabe el total hasta pagarlo (GM-15) */
const VARIABLE_KINDS: SplitKind[] = ['equal', 'percent'];

/** Lo escrito en "qué es" y "monto" al cambiar entre "una vez" y "fijo" en el gasto nuevo, para no perderlo */
export interface ExpenseDraft {
  title: string;
  amount: string;
}

/**
 * Formulario de un fijo (GM-09/GM-11). Se crea desde "gasto nuevo" en modo "fijo" (`header` trae esos chips)
 * y se edita tocándolo en la lista (`id`).
 */
export function FixedForm({ id, header, draft }: { id?: string; header?: ReactNode; draft?: ExpenseDraft }) {
  const { close } = useSheet();
  const [existing] = useState(() => (id ? fixed.get(id) : null));
  const allGroups = useQuery(() => groups.list());
  const [carried] = useState(() => !existing && !!(draft?.title || draft?.amount));

  const [name, setNameRaw] = useState(existing?.name ?? draft?.title ?? '');
  const [amountText, setAmountRaw] = useState(existing ? (existing.variable ? '' : amountInput(existing.amount)) : (draft?.amount ?? ''));
  const [variable, setVariable] = useState(existing?.variable ?? false);
  const [freq, setFreq] = useState<Freq>(existing?.freq ?? 'monthly');
  const [alias, setAlias] = useState(existing?.alias ?? '');
  const [app, setApp] = useState(existing?.pay_app ?? 'mercadopago');
  const [groupId, setGroupId] = useState(existing?.group_id ?? NO_GROUP);
  const members = useQuery(() => (groupId ? groups.members(groupId) : []), [groupId]);
  const [error, setError] = useState<string | null>(null);
  const { editing, readOnly, startEditing, focusRef } = useEditMode(!!existing);

  const setName = (t: string) => {
    setNameRaw(t);
    setError(null);
    if (draft) draft.title = t;
  };
  const setAmount = (t: string) => {
    setAmountRaw(t);
    setError(null);
    if (draft) draft.amount = t;
  };

  const amount = parseMoney(amountText);
  // con grupo, cómo se divide al pagarlo (GM-15); los fijos de antes, en partes iguales entre todos
  const split = useSplit(members, variable ? null : amount, existing?.split ? { kind: existing.split_kind, values: existing.split } : null);
  const canSave = !!name.trim() && (variable || !!amount) && (!groupId || split.valid);

  const save = () => {
    if (!name.trim()) return setError(t('money.fixed.errName'));
    if (!variable && !amount) return setError(t('money.fixed.errAmount'));
    if (groupId && !split.valid)
      return setError(t(!split.active.length ? 'money.expense.errPeople' : split.kind === 'percent' ? 'money.expense.errPercent' : 'money.expense.errExact'));
    // en partes iguales entre todos no se guarda la división: así incluye a quien se sume después al grupo
    const everyone = split.kind === 'equal' && members.every((m) => split.active.includes(m.id));
    fixed.save({
      id: existing?.id,
      name: name.trim(),
      amount: variable ? 0 : amount!,
      freq,
      variable,
      alias: alias.trim() || null,
      pay_app: app,
      group_id: groupId || null,
      split_kind: split.kind,
      split: groupId && !everyone ? split.chosen() : null,
    });
    close();
  };

  // cerrar sin "guardar": si se puede, se guarda solo; si no, se pregunta antes de descartar
  const dirty = useDirty({ name, amountText, variable, freq, alias, app, groupId, split: split.dirtyKey }) || carried;
  useDismissGuard(editGuard(editing, { dirty, save: canSave ? save : null, saved: t('money.fixed.saved') }));

  const remove = async () => {
    if (await confirm({ title: t('money.fixed.deleteTitle'), message: existing?.name, confirmLabel: t('common.delete'), destructive: true })) {
      offerUndo(t('money.fixed.deleted'), fixed.remove(existing!.id));
      dropPayment(existing!.id);
      close();
    }
  };

  return (
    <SheetBody
      scroll
      title={existing ? t('money.fixed.titleEdit') : t('money.expense.titleNew')}
      right={existing && <IconButton name="trash" label={t('money.fixed.deleteA11y')} color={colors.clay} onPress={remove} />}
    >
      {header}
      <Field ref={focusRef} readOnly={readOnly} label={t('money.fixed.what')} value={name} onChangeText={setName} placeholder={t('money.fixed.whatPlaceholder')} autoFocus={!existing && !header} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
        <View style={{ flex: 1 }}>
          {variable ? (
            <Field label={t('common.amount')} value={readOnly ? t('money.fixed.askOnPay') : ''} editable={false} focusable={false} placeholder={t('money.fixed.askOnPay')} />
          ) : (
            <Field readOnly={readOnly} label={t('common.amount')} value={amountText} onChangeText={setAmount} placeholder="$0" keyboardType="decimal-pad" />
          )}
        </View>
        {editing && (
          <View style={{ alignItems: 'center', gap: 2, paddingBottom: 6 }}>
            <Body>{t('money.fixed.varies')}</Body>
            <Toggle value={variable} onChange={(v) => (setVariable(v), v && split.kind === 'exact' && split.setKind('equal'), setError(null))} label={t('money.fixed.variesA11y')} />
          </View>
        )}
      </View>
      {variable && <Muted>{t('money.fixed.variableHint')}</Muted>}
      <View style={{ gap: 8 }}>
        <Label>{t('money.fixed.every')}</Label>
        <ChipRow small options={FREQS} value={freq} onChange={setFreq} readOnly={readOnly} />
      </View>
      <Field readOnly={readOnly} label={t('money.fixed.alias')} value={alias} onChangeText={setAlias} placeholder={t('money.fixed.aliasPlaceholder')} autoCapitalize="none" autoCorrect={false} />
      <View style={{ gap: 8 }}>
        <Label>{t('money.fixed.payWith')}</Label>
        <ChipRow small options={PAY_APPS.map((a) => ({ value: a.key, label: appLabel(a) }))} value={app} onChange={setApp} readOnly={readOnly} />
      </View>
      {allGroups.length > 0 && (editing || !!groupId) && (
        <View style={{ gap: 8 }}>
          <Label>{t('money.fixed.gmGroup')}</Label>
          <ChipRow
            small
            scroll
            options={[{ value: NO_GROUP, label: t('money.fixed.none') }, ...allGroups.map((g) => ({ value: g.id, label: `${g.emoji} ${g.name}` }))]}
            value={groupId}
            onChange={(g) => (setGroupId(g), split.reset(), setError(null))}
            readOnly={readOnly}
          />
          {!!groupId && <Muted>{t('money.fixed.groupHint')}</Muted>}
        </View>
      )}
      {!!groupId && <SplitFields split={split} members={members} readOnly={readOnly} kinds={variable ? VARIABLE_KINDS : undefined} />}
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
      {editing ? <Button label={t('common.save')} icon="check" onPress={save} /> : <EditButton onPress={startEditing} />}
    </SheetBody>
  );
}

/** Abre un fijo de la lista para editarlo (la misma sheet de "gasto nuevo" en modo fijo, sin los chips) */
export const openFixedSheet = (id: string) => openSheet(() => <FixedForm id={id} />);
