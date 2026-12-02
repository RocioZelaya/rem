import { useState } from 'react';
import { View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { ChipRow } from '@/components/Chip';
import { dateLabel, PickerButton, pickDate, pickTime } from '@/components/DateTimeFields';
import { Field } from '@/components/Field';
import { Toggle } from '@/components/Layout';
import { RecurrencePicker } from '@/components/RecurrencePicker';
import { choose, confirm } from '@/components/sheets/dialogs';
import { EditButton, editGuard, useEditMode } from '@/components/sheets/edit';
import { useDirty, useDismissGuard } from '@/components/sheets/guard';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { offerUndo } from '@/components/UndoToast';
import { events } from '@/db/events';
import { enableNotify } from '@/features/notify/enable';
import { getPrefs, REMIND_OPTIONS, remindLabel } from '@/features/notify/prefs';
import type { EventKind } from '@/db/types';
import { t } from '@/i18n';
import { dayKey } from '@/lib/dates';
import { parseRule, type Rule } from '@/lib/recurrence';
import { colors } from '@/theme/tokens';

// 'evento' / 'cita' son las claves guardadas; la etiqueta se traduce
const kinds = () => [
  { value: 'evento' as const, label: t('money.event.kinds.evento') },
  { value: 'cita' as const, label: t('money.event.kinds.cita'), color: colors.blushDeep, ink: colors.roseInk },
];

function EventEditor({ id, date, occurrence }: { id?: string; date?: string; occurrence?: string }) {
  const { close } = useSheet();
  const [existing] = useState(() => (id ? events.get(id) : null));
  const [title, setTitle] = useState(existing?.title ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [day, setDay] = useState(existing?.date ?? date ?? dayKey(new Date()));
  const [time, setTime] = useState<string | null>(existing ? existing.time : '10:00');
  const [kind, setKind] = useState<EventKind>(existing?.kind ?? 'evento');
  const [rule, setRule] = useState<Rule>(parseRule(existing?.rule));
  // los nuevos proponen el aviso por defecto si los avisos del calendario están prendidos
  const [remind, setRemind] = useState<number | null>(() => (existing ? existing.remind : getPrefs().calendar.on ? getPrefs().calendar.defaultRemind : null));
  const [error, setError] = useState<string | null>(null);
  const { editing, readOnly, startEditing, focusRef } = useEditMode(!!existing);

  const save = () => {
    if (!title.trim()) return setError(t('money.event.errTitle'));
    // si moviste el día después del "hasta", el evento no aparecería nunca: queda sin fin
    const fixed = rule.until && rule.until < day ? { ...rule, until: null } : rule;
    events.save({ id: existing?.id, title: title.trim(), notes: notes.trim() || null, date: day, time, kind, rule: fixed, remind });
    close();
  };

  // cerrar sin "guardar": con título se guarda solo; sin título, se pregunta antes de descartar
  const dirty = useDirty({ title, notes, day, time, kind, rule, remind });
  useDismissGuard(editGuard(editing, { dirty, save: title.trim() ? save : null, saved: kind === 'cita' ? t('money.event.savedCita') : t('money.event.savedEvent') }));

  const remove = async () => {
    if (!existing) return;
    if (parseRule(existing.rule).freq !== 'none' && occurrence) {
      const pick = await choose(t('money.event.whatDelete'), [
        { key: 'one', label: t('money.event.onlyThisDay'), hint: dateLabel(occurrence), icon: 'calendar' },
        { key: 'all', label: t('money.event.wholeSeries'), icon: 'trash', destructive: true },
      ]);
      if (pick === 'one') offerUndo(t('money.event.dayDeleted'), events.skipDay(existing.id, occurrence));
      if (pick === 'all') offerUndo(t('money.event.seriesDeleted'), events.remove(existing.id));
      if (pick) close();
      return;
    }
    if (await confirm({ title: t('money.event.deleteTitle'), message: t('money.event.deleteMsg', { title: existing.title }), confirmLabel: t('common.delete'), destructive: true })) {
      offerUndo(t('money.event.deleted'), events.remove(existing.id));
      close();
    }
  };

  return (
    <SheetBody
      scroll
      title={readOnly ? t(`money.event.kinds.${kind}`) : existing ? t('common.edit') : t('money.event.new')}
      right={existing && <IconButton name="trash" label={t('common.Delete')} color={colors.clay} onPress={remove} />}
    >
      {editing && <ChipRow options={kinds()} value={kind} onChange={setKind} />}
      <Field
        ref={focusRef}
        readOnly={readOnly}
        label={t('money.event.title')}
        value={title}
        onChangeText={(s) => {
          setTitle(s);
          setError(null);
        }}
        placeholder={t('money.event.titlePlaceholder')}
        autoFocus={!existing}
      />
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <PickerButton label={t('common.day')} value={dateLabel(readOnly && occurrence ? occurrence : day)} readOnly={readOnly} onPress={() => pickDate(day, setDay)} />
        <PickerButton label={t('common.time')} value={time ?? t('money.calendar.allDay')} disabled={!time && editing} readOnly={readOnly} onPress={() => time && pickTime(time, setTime)} />
      </View>
      {editing && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Muted style={{ fontSize: 15, color: colors.ink }}>{t('money.calendar.allDay')}</Muted>
          <Toggle label={t('money.calendar.allDay')} value={!time} onChange={(v) => setTime(v ? null : '10:00')} />
        </View>
      )}
      <RecurrencePicker rule={rule} onChange={setRule} start={day} readOnly={readOnly} />
      {(editing || remind !== null) && (
      <View style={{ gap: 6 }}>
        <Muted>{t('money.event.remind')}</Muted>
        <ChipRow
          small
          readOnly={readOnly}
          options={REMIND_OPTIONS.filter((o) => time || o.allDay).map((o) => ({ value: String(o.value), label: remindLabel(o.value, !time) }))}
          value={String(time ? remind : remind === null ? null : remind >= 1440 ? 1440 : 0)}
          onChange={(v) => {
            const next = v === 'null' ? null : Number(v);
            setRemind(next);
            // elegir un aviso prende los avisos del calendario (y pide el permiso si hace falta)
            if (next !== null) enableNotify('calendar');
          }}
        />
      </View>
      )}
      <Field readOnly={readOnly} label={t('money.event.notes')} value={notes} onChangeText={setNotes} placeholder={t('money.event.optional')} multiline style={{ minHeight: 80 }} />
      {editing ? <Button label={t('common.save')} icon="check" onPress={save} /> : <EditButton onPress={startEditing} />}
    </SheetBody>
  );
}

/** Abre el editor. `occurrence` es el día tocado cuando el evento se repite. */
export const openEventSheet = (opts: { id?: string; date?: string; occurrence?: string } = {}) =>
  openSheet(() => <EventEditor {...opts} />);
