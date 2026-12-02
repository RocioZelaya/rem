import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { ChipOption, ChipRow } from '@/components/Chip';
import { Field } from '@/components/Field';
import { Body, Label, Muted } from '@/components/Text';
import { ME, type Person, type SplitKind } from '@/db/girlmath';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';
import { amountInput, money, parseMoney, splitEqual, splitPercent } from './balances';
import { PersonPicker } from './PersonPicker';

export const SPLIT_KINDS: SplitKind[] = ['equal', 'exact', 'percent'];
const splitOptions = (kinds: SplitKind[]): ChipOption<SplitKind>[] => kinds.map((value) => ({ value, label: t(`money.expense.splits.${value}`) }));

const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
const pctOf = (s: string | undefined) => Number((s ?? '').replace(',', '.')) || 0;

/** Cómo arranca una división: tipo y, por persona, el monto o el % (vacío = todos los del grupo en partes iguales) */
export interface SplitInit {
  kind: SplitKind;
  values: Record<string, number>;
}

/**
 * Estado de "se divide" (GM-03), común a un gasto y a un fijo con grupo (GM-15): participantes, tipo, montos o %,
 * y la división que resulta (`preview`, null si no suma) y lo que falta asignar (`rest`).
 */
export function useSplit(members: Person[], amount: number | null, init?: SplitInit | null) {
  const [kind, setKind] = useState<SplitKind>(init?.kind ?? 'equal');
  const [participants, setParticipants] = useState<string[]>(() => Object.keys(init?.values ?? {}));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(init?.values ?? {}).map(([p, v]) => [p, amountInput(v)])),
  );
  // por defecto participan todos los miembros del grupo
  const active = participants.length ? participants.filter((p) => members.some((m) => m.id === p)) : members.map((m) => m.id);

  const preview = useMemo(() => {
    if (!amount) return null;
    if (kind === 'equal') return splitEqual(amount, active);
    if (kind === 'percent') {
      const pct = Object.fromEntries(active.map((p) => [p, pctOf(values[p])]));
      const sum = Object.values(pct).reduce((a, b) => a + b, 0);
      // margen para el redondeo de los % que se reconstruyen desde montos al reabrir un gasto
      return Math.abs(sum - 100) < 0.05 ? splitPercent(amount, pct) : null;
    }
    const shares = active.map((p) => ({ person_id: p, amount: parseMoney(values[p] ?? '') ?? 0 }));
    const sum = shares.reduce((a, s) => a + s.amount, 0);
    return Math.abs(sum - amount) < 0.01 ? shares : null;
  }, [amount, kind, active, values]);

  // los % se validan aunque no haya monto (un fijo que varía, GM-11/15)
  const rest = useMemo(() => {
    if (kind === 'equal') return null;
    if (kind === 'percent') return 100 - active.reduce((a, p) => a + pctOf(values[p]), 0);
    if (!amount) return null;
    return amount - active.reduce((a, p) => a + (parseMoney(values[p] ?? '') ?? 0), 0);
  }, [amount, kind, active, values]);

  /** Los % o montos elegidos por persona, para guardarlos (los fijos guardan la división, no las partes) */
  const chosen = (): Record<string, number> =>
    Object.fromEntries(active.map((p) => [p, kind === 'percent' ? pctOf(values[p]) : kind === 'exact' ? (parseMoney(values[p] ?? '') ?? 0) : 1]));

  return {
    kind,
    setKind,
    active,
    values,
    setValue: (p: string, s: string) => setValues((v) => ({ ...v, [p]: s })),
    toggle: (p: string) => setParticipants(toggleIn(active, p)),
    /** Al cambiar de grupo: vuelven a participar todos */
    reset: () => setParticipants([]),
    preview,
    rest,
    /** La división cierra: alguien participa y los % suman 100 o los montos el total (sin monto, solo iguales o %) */
    valid: active.length > 0 && (kind === 'equal' || (kind === 'percent' ? Math.abs(rest ?? 0) < 0.05 : !!preview)),
    chosen,
    /** Para saber si cambió algo (DIS-10) */
    dirtyKey: { kind, participants, values },
  };
}

export type Split = ReturnType<typeof useSplit>;

/** Los % de las partes guardadas de un gasto, o sus montos (para reabrirlo con la misma división) */
export function splitFromShares(kind: SplitKind, amount: number, shares: { person_id: string; amount: number }[]): SplitInit {
  return {
    kind,
    values: Object.fromEntries(
      shares.map((s) => [s.person_id, kind === 'percent' && amount ? Math.round((s.amount / amount) * 10000) / 100 : s.amount]),
    ),
  };
}

/** "se divide": tipo, entre quiénes y, si no es en partes iguales, el monto o % de cada una, con lo que falta asignar */
export function SplitFields({ split, members, readOnly, kinds = SPLIT_KINDS }: { split: Split; members: Person[]; readOnly?: boolean; kinds?: SplitKind[] }) {
  const { kind, active, values, preview, rest } = split;
  const nameOf = (p: string) => (p === ME ? t('money.me') : (members.find((m) => m.id === p)?.name ?? ''));
  return (
    <>
      <View style={{ gap: 8 }}>
        <Label>{t('money.expense.split')}</Label>
        <ChipRow small options={splitOptions(kinds)} value={kind} onChange={split.setKind} readOnly={readOnly} />
        <PersonPicker allowAdd={false} only={members} selected={active} onToggle={split.toggle} readOnly={readOnly} />
      </View>
      {kind !== 'equal' &&
        active.map((p) => (
          <View key={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Body style={{ flex: 1 }}>{nameOf(p)}</Body>
            <View style={{ width: 120 }}>
              <Field
                readOnly={readOnly}
                value={values[p] ?? ''}
                onChangeText={(s) => split.setValue(p, s)}
                placeholder={kind === 'percent' ? '%' : '$'}
                keyboardType="decimal-pad"
                accessibilityLabel={t(kind === 'percent' ? 'money.expense.percentOf' : 'money.expense.amountOf', { name: nameOf(p) })}
              />
            </View>
          </View>
        ))}
      {rest !== null && Math.abs(rest) >= 0.01 && (
        <Muted style={{ color: colors.clayInk }}>
          {t(rest > 0 ? 'money.expense.missing' : 'money.expense.extra', {
            value: kind === 'percent' ? `${Math.abs(rest).toFixed(0)}%` : money(Math.abs(rest)),
          })}
        </Muted>
      )}
      {kind === 'equal' && preview && preview.length > 0 && <Muted>{t('money.expense.each', { amount: money(preview[preview.length - 1].amount) })}</Muted>}
    </>
  );
}
