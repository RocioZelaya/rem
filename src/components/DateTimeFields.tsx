import { useState } from 'react';
import { Keyboard, Text, View } from 'react-native';
import { Button, IconButton } from './Button';
import { MonthGrid } from './MonthGrid';
import { Press } from './Press';
import { SheetBody } from './sheets/SheetBody';
import { useSheet } from './sheets/SheetHost';
import { openSheet } from './sheets/store';
import { Label, Title } from './Text';
import { t } from '@/i18n';
import { fromKey, useToday } from '@/lib/dates';
import { colors, fonts, radius } from '@/theme/tokens';

/* Selectores de fecha y hora como sheets (reemplazan los diálogos nativos) */

export interface PickDateOptions {
  /** días anteriores no se pueden elegir */
  minDate?: string;
  /** días posteriores no se pueden elegir (p. ej. una regla no puede empezar mañana) */
  maxDate?: string;
  /** día marcado; por defecto `initial`. null = ninguno (solo se abre en ese mes) */
  selected?: string | null;
  /** botón para dejar la fecha vacía (p. ej. "sin fin") */
  onClear?: () => void;
  clearLabel?: string;
  /** "hoy" además de ir al mes elige el día (por defecto sí) */
  todaySelects?: boolean;
}

function DatePickerContent({ initial, onPick, title, opts = {} }: { initial: string; onPick: (d: string) => void; title: string; opts?: PickDateOptions }) {
  const { close } = useSheet();
  const today = useToday();
  const [month, setMonth] = useState(fromKey(initial));
  const { minDate, maxDate, onClear, clearLabel = t('money.picker.noDate') } = opts;
  return (
    <SheetBody title={title}>
      <MonthGrid
        month={month}
        onMonthChange={setMonth}
        selected={opts.selected === undefined ? initial : opts.selected}
        today={today}
        minDate={minDate}
        maxDate={maxDate}
        todaySelects={opts.todaySelects ?? true}
        onSelect={(d) => {
          onPick(d);
          close();
        }}
      />
      {onClear && (
        <Button
          label={clearLabel}
          tone="soft"
          onPress={() => {
            onClear();
            close();
          }}
        />
      )}
    </SheetBody>
  );
}

/** Abre el calendario como sheet. El teclado se cierra antes: si no, tapa el calendario */
export const pickDate = (initial: string, onPick: (d: string) => void, title = t('money.picker.pickDay'), opts: PickDateOptions = {}) => {
  Keyboard.dismiss();
  openSheet(() => <DatePickerContent initial={initial} onPick={onPick} title={title} opts={opts} />);
};

const pad = (n: number) => String(n).padStart(2, '0');

function Stepper({ value, onChange, step, max, label }: { value: number; onChange: (n: number) => void; step: number; max: number; label: string }) {
  const wrap = (n: number) => ((n % max) + max) % max;
  return (
    <View style={{ alignItems: 'center', gap: 4 }}>
      <IconButton name="up" label={t('money.picker.more', { label })} onPress={() => onChange(wrap(value + step))} />
      <Text style={{ fontFamily: fonts.title, fontSize: 44, color: colors.ink, minWidth: 70, textAlign: 'center' }}>{pad(value)}</Text>
      <IconButton name="down" label={t('money.picker.less', { label })} onPress={() => onChange(wrap(value - step))} />
    </View>
  );
}

function TimePickerContent({ initial, onPick }: { initial: string; onPick: (t: string) => void }) {
  const { close } = useSheet();
  const [h0, m0] = initial.split(':').map(Number);
  const [h, setH] = useState(h0);
  const [m, setM] = useState(m0 - (m0 % 5));
  return (
    <SheetBody title={t('money.picker.pickTime')}>
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 16 }}>
        <Stepper value={h} onChange={setH} step={1} max={24} label={t('common.time')} />
        <Title style={{ fontSize: 40 }}>:</Title>
        <Stepper value={m} onChange={setM} step={5} max={60} label={t('money.picker.minutes')} />
      </View>
      <Button
        label={t('money.picker.done', { time: `${pad(h)}:${pad(m)}` })}
        onPress={() => {
          onPick(`${pad(h)}:${pad(m)}`);
          close();
        }}
      />
    </SheetBody>
  );
}

export const pickTime = (initial: string, onPick: (t: string) => void) => {
  Keyboard.dismiss();
  openSheet(() => <TimePickerContent initial={initial} onPick={onPick} />);
};

/** Botón con etiqueta y valor que abre un selector. `readOnly` (DIS-13): se ve igual pero no se puede tocar */
export function PickerButton({ label, value, onPress, disabled, readOnly }: { label: string; value: string; onPress: () => void; disabled?: boolean; readOnly?: boolean }) {
  return (
    <Press
      onPress={onPress}
      disabled={disabled || readOnly}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      style={{
        flex: 1,
        minHeight: 56,
        justifyContent: 'center',
        gap: 2,
        paddingHorizontal: 12,
        borderRadius: radius.field,
        borderWidth: 1,
        borderColor: colors.line,
        backgroundColor: colors.paper,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <Label style={{ fontSize: 11 }}>{label}</Label>
      <Text style={{ fontFamily: fonts.body, fontSize: 15, color: colors.ink }}>{value}</Text>
    </Press>
  );
}

export { dateLabel } from '@/lib/dates';
