import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { dateLabel, pickDate, PickerButton } from '@/components/DateTimeFields';
import { EditButton, editGuard, useEditMode } from '@/components/sheets/edit';
import { useDirty, useDismissGuard } from '@/components/sheets/guard';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { offerUndo } from '@/components/UndoToast';
import { periods } from '@/db/cycle';
import { t } from '@/i18n';
import { useToday } from '@/lib/dates';
import { deletePeriod, editPeriod, startPeriod } from './actions';

/** Anotar o corregir una regla: inicio y fin (el fin puede quedar abierto mientras dura) */
function PeriodEditor({ id }: { id?: string }) {
  const { close } = useSheet();
  const today = useToday();
  const row = id ? periods.get(id) : null;
  const [start, setStart] = useState(row?.start_date ?? today);
  const [end, setEnd] = useState<string | null>(row?.end_date ?? null);
  const { editing, readOnly, startEditing } = useEditMode(!!row);

  const save = () => {
    if (row) offerUndo(t('cycle.period.corrected'), editPeriod(row.id, start, end && end >= start ? end : null));
    else {
      const newId = startPeriod(start);
      if (end && end >= start) editPeriod(newId, start, end);
    }
    close();
  };

  // DIS-10: en edición, cerrar deslizando o con atrás guarda las fechas cambiadas
  const dirty = useDirty({ start, end });
  useDismissGuard(editGuard(editing, { dirty, save, saved: row ? t('cycle.period.corrected') : t('cycle.period.saved') }));

  return (
    <SheetBody title={readOnly ? t('cycle.period.viewTitle') : row ? t('cycle.period.editTitle') : t('cycle.period.newTitle')}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <PickerButton
          readOnly={readOnly}
          label={t('cycle.period.started')}
          value={dateLabel(start)}
          onPress={() => pickDate(start, setStart, t('cycle.period.firstDay'), { todaySelects: true, maxDate: today })}
        />
        <PickerButton
          readOnly={readOnly}
          label={t('cycle.period.ended')}
          value={end ? dateLabel(end) : t('cycle.period.notYet')}
          onPress={() => pickDate(end ?? start, setEnd, t('cycle.period.lastDay'), { minDate: start, maxDate: today, selected: end, onClear: () => setEnd(null), clearLabel: t('cycle.period.notEndedYet') })}
        />
      </View>
      {row && row.source !== 'manual' && <Muted>{t('cycle.period.fromFlo')}</Muted>}
      {editing ? <Button label={t('common.save')} icon="check" onPress={save} /> : <EditButton onPress={startEditing} />}
      {row?.source === 'manual' && (
        <Button
          label={t('common.delete')}
          tone="soft"
          icon="trash"
          onPress={() => {
            offerUndo(t('cycle.period.deleted'), deletePeriod(row.id));
            close();
          }}
        />
      )}
    </SheetBody>
  );
}

export const openPeriodSheet = (id?: string) => openSheet(() => <PeriodEditor id={id} />);
