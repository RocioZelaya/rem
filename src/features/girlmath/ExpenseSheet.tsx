import { type ReactNode, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { ChipOption, ChipRow } from '@/components/Chip';
import { dateLabel, PickerButton, pickDate } from '@/components/DateTimeFields';
import { Field } from '@/components/Field';
import { confirm } from '@/components/sheets/dialogs';
import { EditButton, editGuard, useEditMode } from '@/components/sheets/edit';
import { useDirty, useDismissGuard } from '@/components/sheets/guard';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Label, Muted } from '@/components/Text';
import { offerUndo } from '@/components/UndoToast';
import { useQuery } from '@/db';
import { expenses, groups, ME } from '@/db/girlmath';
import { FixedForm, type ExpenseDraft } from '@/features/fixed/FixedSheet';
import { t } from '@/i18n';
import { dayKey } from '@/lib/dates';
import { colors } from '@/theme/tokens';
import { amountInput, parseMoney } from './balances';
import { PersonPicker } from './PersonPicker';
import { SplitFields, splitFromShares, useSplit } from './SplitEditor';

/** El "grupo" de un gasto personal, sin grupo (GM-12) */
const PERSONAL = '';

function ExpenseForm({ id, groupId: groupParam, copyOf, header, draft }: ExpenseOpts & { header?: ReactNode; draft?: ExpenseDraft }) {
  const { close } = useSheet();
  const [existing] = useState(() => (id ? expenses.get(id) : null));
  // "repetir": un gasto nuevo con los datos de otro y la fecha de hoy
  const [source] = useState(() => existing ?? (copyOf ? expenses.get(copyOf) : null));
  const allGroups = useQuery(() => groups.list());
  // '' = personal, sin grupo (GM-12): sin grupos arranca ahí
  const [groupId, setGroupId] = useState(source ? (source.group_id ?? PERSONAL) : (groupParam ?? allGroups[0]?.id ?? PERSONAL));
  const personal = groupId === PERSONAL;
  const members = useQuery(() => (groupId ? groups.members(groupId) : []), [groupId]);

  const [carried] = useState(() => !source && !!(draft?.title || draft?.amount));
  const [title, setTitleRaw] = useState(source?.title ?? draft?.title ?? '');
  const [amountText, setAmountRaw] = useState(source ? amountInput(source.amount) : (draft?.amount ?? ''));
  // lo escrito pasa al otro modo si cambia a "fijo"
  const setTitle = (s: string) => {
    setTitleRaw(s);
    if (draft) draft.title = s;
  };
  const setAmountText = (s: string) => {
    setAmountRaw(s);
    if (draft) draft.amount = s;
  };
  const [paidBy, setPaidBy] = useState(source?.paid_by ?? ME);
  const [date, setDate] = useState(existing?.date ?? dayKey(new Date()));
  const amount = parseMoney(amountText);
  // en porcentajes se guardan montos: se vuelven a mostrar como el % que eran. Un personal no trae división:
  // al pasarlo a un grupo arranca en partes iguales entre todos (GM-14)
  const split = useSplit(members, amount, source?.group_id ? splitFromShares(source.split_kind, source.amount, source.shares) : null);
  const [error, setError] = useState<string | null>(null);
  const { editing, readOnly, startEditing, focusRef } = useEditMode(!!existing);

  const canSave = !!title.trim() && !!amount && (personal || (split.active.length > 0 && !!split.preview));

  const save = () => {
    if (!title.trim()) return setError(t('money.expense.errTitle'));
    if (!amount) return setError(t('money.expense.errAmount'));
    // personal: pagado por mí y todo a mi parte, sin división ni "quién pagó" (GM-12)
    if (personal) {
      expenses.savePersonal({ id: existing?.id, title: title.trim(), amount, date });
      return close();
    }
    if (split.active.length === 0) return setError(t('money.expense.errPeople'));
    if (!split.preview) return setError(t(split.kind === 'percent' ? 'money.expense.errPercent' : 'money.expense.errExact'));
    expenses.save({ id: existing?.id, group_id: groupId, title: title.trim(), amount, paid_by: paidBy, date, split_kind: split.kind, shares: split.preview });
    close();
  };

  // cerrar sin "guardar": si el gasto cierra se guarda solo; si no, se pregunta antes de descartar
  const dirty = useDirty({ groupId, title, amountText, paidBy, date, split: split.dirtyKey }) || carried;
  useDismissGuard(editGuard(editing, { dirty, save: canSave ? save : null, saved: t('money.expense.saved') }));

  const remove = async () => {
    if (await confirm({ title: t('money.expense.deleteTitle'), message: existing?.title, confirmLabel: t('common.delete'), destructive: true })) {
      offerUndo(t('money.expense.deleted'), expenses.remove(existing!.id));
      close();
    }
  };

  return (
    <SheetBody
      scroll
      title={existing ? t('money.expense.title') : t('money.expense.titleNew')}
      right={existing && <IconButton name="trash" label={t('money.expense.deleteA11y')} color={colors.clay} onPress={remove} />}
    >
      {header}
      {/* también al editar se cambia de grupo o se pasa a personal (GM-14); en solo lectura, solo el elegido */}
      <View style={{ gap: 8 }}>
        <Label>{t('money.expense.group')}</Label>
        <ChipRow
          small
          scroll
          readOnly={readOnly}
          options={[
            ...allGroups.map((g) => ({ value: g.id, label: `${g.emoji} ${g.name}` })),
            { value: PERSONAL, label: t('money.expense.personal') },
          ]}
          value={groupId}
          onChange={(g) => {
            setGroupId(g);
            split.reset();
            setPaidBy(ME);
          }}
        />
      </View>
      <Field
        ref={focusRef}
        readOnly={readOnly}
        label={t('money.expense.what')}
        value={title}
        onChangeText={(s) => (setTitle(s), setError(null))}
        placeholder={t('money.expense.whatPlaceholder')}
        autoFocus={!source && !header}
      />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field
            readOnly={readOnly}
            label={t('common.amount')}
            value={amountText}
            onChangeText={(s) => (setAmountText(s), setError(null))}
            placeholder="$0"
            keyboardType="decimal-pad"
          />
        </View>
        <PickerButton label={t('common.day')} value={dateLabel(date)} readOnly={readOnly} onPress={() => pickDate(date, setDate)} />
      </View>

      {personal ? (
        <Muted>{t('money.expense.personalHint')}</Muted>
      ) : (
        <>
          <View style={{ gap: 8 }}>
            <Label>{t('money.expense.paid')}</Label>
            <PersonPicker single allowAdd={false} only={members} selected={[paidBy]} onToggle={setPaidBy} readOnly={readOnly} />
          </View>

          <SplitFields split={split} members={members} readOnly={readOnly} />
        </>
      )}
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
      {editing ? <Button label={t('common.save')} icon="check" onPress={save} /> : <EditButton onPress={startEditing} />}
      {/* en edición no: cerraría sin guardar lo escrito y copiaría lo guardado (DIS-10) */}
      {existing && readOnly && (
        <Button
          label={t('money.expense.repeat')}
          tone="soft"
          icon="repeat"
          onPress={() => {
            close();
            openExpenseSheet({ copyOf: existing.id });
          }}
        />
      )}
    </SheetBody>
  );
}

type Mode = 'once' | 'fixed';
const modes = (): ChipOption<Mode>[] => [
  { value: 'once', label: t('money.expense.once') },
  { value: 'fixed', label: t('money.expense.fixed') },
];

/** Gasto nuevo: arranca con "una vez · fijo" (GM-09); sin grupos arranca en "fijo", y "una vez" en personal (GM-12) */
function NewExpense(opts: ExpenseOpts) {
  const [hasGroups] = useState(() => groups.list().length > 0);
  const [mode, setMode] = useState<Mode>(hasGroups ? 'once' : 'fixed');
  const draft = useRef<ExpenseDraft>({ title: '', amount: '' }).current;
  const header = <ChipRow options={modes()} value={mode} onChange={setMode} />;
  if (mode === 'fixed') return <FixedForm header={header} draft={draft} />;
  return <ExpenseForm {...opts} header={header} draft={draft} />;
}

type ExpenseOpts = { id?: string; groupId?: string; copyOf?: string };
export const openExpenseSheet = (opts: ExpenseOpts = {}) =>
  openSheet(() => (opts.id || opts.copyOf ? <ExpenseForm {...opts} /> : <NewExpense {...opts} />));
