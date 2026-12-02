import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { ChipRow } from '@/components/Chip';
import { Field } from '@/components/Field';
import { useDirty, useDismissGuard } from '@/components/sheets/guard';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Label, Muted } from '@/components/Text';
import { toast } from '@/components/UndoToast';
import { dayLogs } from '@/db/cycle';
import { t } from '@/i18n';
import { fmt, useToday } from '@/lib/dates';
import { colors } from '@/theme/tokens';
import { writeSex } from './healthConnect';
import {
  ALTER_KEYS,
  BODY_KEYS,
  chipLabel,
  FLUID_KEYS,
  formatTemp,
  fromStored,
  LH_KEYS,
  MOOD_KEYS,
  parseTemp,
  PILL_KEYS,
  PREG_KEYS,
  SEX_KEYS,
  sexValue,
  storedKeys,
  toSigns,
  type DayLog,
  type FluidKey,
  type LhKey,
  type PregKey,
} from './symptoms';

/** Lo anotado un día, legible (para el botón de fases y la sheet del día) */
export function loadDayLog(date: string): DayLog {
  const { keys, signs } = dayLogs.get(date);
  return fromStored(keys, signs);
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Label>{title}</Label>
      {children}
    </View>
  );
}

/** "¿cómo te sentís hoy?": chips por grupo; se guarda al cerrar (DIS-10) */
function SymptomEditor({ date }: { date: string }) {
  const { close } = useSheet();
  const today = useToday();
  const [initial] = useState(() => loadDayLog(date));
  const [keys, setKeys] = useState(initial.keys);
  const [fluid, setFluid] = useState<FluidKey | null>(initial.fluid);
  const [lh, setLh] = useState<LhKey | null>(initial.lh);
  const [preg, setPreg] = useState<PregKey | null>(initial.preg);
  const [temp, setTemp] = useState(initial.bbt != null ? formatTemp(initial.bbt) : '');
  const bbt = parseTemp(temp);

  const save = () => {
    const log: DayLog = { keys, preg, fluid, lh, bbt: bbt ?? null };
    dayLogs.save(date, storedKeys(log), toSigns(date, log));
    // relaciones → Health Connect / Apple Salud (sin permiso no pasa nada); solo si cambió
    if (sexValue(keys) !== sexValue(initial.keys)) void writeSex(date, sexValue(keys));
  };
  const dirty = useDirty({ keys: [...keys].sort(), preg, fluid, lh, temp });
  // con una temperatura ilegible no se guarda: se pregunta antes de descartar
  useDismissGuard({ dirty, save: bbt === undefined ? null : save, saved: t('cycle.symptoms.saved') });

  return (
    <SheetBody scroll title={date === today ? t('cycle.symptoms.titleToday') : t('cycle.symptoms.titleDay', { date: fmt(date, t('cycle.dates.dayMonth')) })}>
      <Group title={t('cycle.symptoms.fluidGroup')}>
        <ChipRow
          small
          options={FLUID_KEYS.map((k) => ({
            value: k,
            label: t(`cycle.symptoms.fluid.${k}`),
            ...(k === 'Bloody' ? { color: colors.blush, ink: colors.roseInk } : {}),
          }))}
          value={fluid}
          onChange={(v) => setFluid((cur) => (cur === v ? null : v))}
        />
      </Group>
      <Group title={t('cycle.symptoms.bodyGroup')}>
        <ChipRow<string> small options={BODY_KEYS.map((k) => ({ value: k, label: chipLabel(k) }))} value={keys} onChange={(v) => setKeys((l) => toggle(l, v))} />
      </Group>
      <Group title={t('cycle.symptoms.moodGroup')}>
        <ChipRow<string>
          small
          options={MOOD_KEYS.map((k) => ({ value: k, label: chipLabel(k), color: colors.blush, ink: colors.roseInk }))}
          value={keys}
          onChange={(v) => setKeys((l) => toggle(l, v))}
        />
      </Group>
      <Group title={t('cycle.symptoms.sexGroup')}>
        <ChipRow<string>
          small
          options={SEX_KEYS.map((k) => ({ value: k, label: chipLabel(k), color: colors.blush, ink: colors.roseInk }))}
          value={keys}
          onChange={(v) => setKeys((l) => toggle(l, v))}
        />
      </Group>
      <Group title={t('cycle.symptoms.pregGroup')}>
        <ChipRow
          small
          options={PREG_KEYS.map((k) => ({ value: k, label: t(`cycle.symptoms.preg.${k}`) }))}
          value={preg}
          onChange={(v) => setPreg((cur) => (cur === v ? null : v))}
        />
      </Group>
      <Group title={t('cycle.symptoms.pillGroup')}>
        <ChipRow<string> small options={PILL_KEYS.map((k) => ({ value: k, label: chipLabel(k) }))} value={keys} onChange={(v) => setKeys((l) => toggle(l, v))} />
      </Group>
      <Group title={t('cycle.symptoms.alterGroup')}>
        <ChipRow<string> small options={ALTER_KEYS.map((k) => ({ value: k, label: chipLabel(k) }))} value={keys} onChange={(v) => setKeys((l) => toggle(l, v))} />
      </Group>
      <Group title={t('cycle.symptoms.testGroup')}>
        <ChipRow
          small
          options={LH_KEYS.map((k) => ({ value: k, label: t(`cycle.symptoms.test.${k}`) }))}
          value={lh}
          onChange={(v) => setLh((cur) => (cur === v ? null : v))}
        />
      </Group>
      <Field
        label={t('cycle.symptoms.tempGroup')}
        value={temp}
        onChangeText={setTemp}
        placeholder={t('cycle.symptoms.tempPlaceholder')}
        keyboardType="decimal-pad"
        maxLength={6}
      />
      {bbt === undefined && <Muted style={{ color: colors.clayInk }}>{t('cycle.symptoms.tempError')}</Muted>}
      <Muted>{t('cycle.symptoms.hint')}</Muted>
      <Button
        label={t('common.save')}
        icon="check"
        disabled={bbt === undefined}
        onPress={() => {
          if (dirty) {
            save();
            toast(t('cycle.symptoms.saved'));
          }
          close();
        }}
      />
    </SheetBody>
  );
}

/** Abre el registro de un día; los días futuros no se anotan */
export function openSymptomSheet(date: string, today: string) {
  if (date > today) return;
  openSheet(() => <SymptomEditor date={date} />);
}
