import { useState } from 'react';
import { View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { Card } from '@/components/Layout';
import { RecurrencePicker } from '@/components/RecurrencePicker';
import { confirm } from '@/components/sheets/dialogs';
import { SheetBody } from '@/components/sheets/SheetBody';
import { openSheet } from '@/components/sheets/store';
import { Label, Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { meds } from '@/db/daily';
import { notes } from '@/db/notes';
import type { MedRow } from '@/db/types';
import { t } from '@/i18n';
import { useToday } from '@/lib/dates';
import { describe, EVERY_DAY, parseRule, type Rule } from '@/lib/recurrence';
import { colors, fonts } from '@/theme/tokens';
import { openNoteSheet } from '../notes/NoteSheet';
import { offerUndo } from '@/components/UndoToast';
import { RemindTimeChip } from '../notify/RemindTimeChip';

function MedRowEditor({ med, today }: { med: MedRow; today: string }) {
  const [name, setName] = useState(med.name);
  const [open, setOpen] = useState(false);
  const rule = med.rule ? parseRule(med.rule) : EVERY_DAY;
  const start = med.rule_start ?? today;

  const remove = async () => {
    if (await confirm({ title: t('money.daily.deleteTitle'), message: t('money.daily.deleteMsg', { name: med.name }), confirmLabel: t('common.delete'), destructive: true })) {
      offerUndo(t('money.daily.deleted'), meds.remove(med.id));
    }
  };

  return (
    <View style={{ gap: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Field
          bare
          value={name}
          onChangeText={setName}
          onEndEditing={() => name.trim() && name !== med.name && meds.update(med.id, { name })}
          accessibilityLabel={t('money.daily.nameA11y', { name: med.name })}
          style={{ flex: 1, fontFamily: fonts.bodySemi, fontSize: 17 }}
        />
        <IconButton name="trash" label={t('money.daily.deleteA11y', { name: med.name })} color={colors.clay} size={20} onPress={remove} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <Chip small label={describe(rule, start)} active={open} onPress={() => setOpen((o) => !o)} />
        <RemindTimeChip what={med.name} value={med.remind_at} onChange={(at) => meds.update(med.id, { remindAt: at })} />
      </View>
      {open && (
        <RecurrencePicker
          label={t('common.frequency')}
          allowNone={false}
          rule={rule}
          start={start}
          onChange={(r) => meds.update(med.id, { rule: r, start })}
        />
      )}
    </View>
  );
}

function DailySettings() {
  const today = useToday();
  const list = useQuery(() => meds.list());
  const pinned = useQuery(() => notes.pinned());
  const [name, setName] = useState('');
  const [rule, setRule] = useState<Rule>(EVERY_DAY);

  const add = () => {
    if (!name.trim()) return;
    meds.add(name, rule, today);
    setName('');
    setRule(EVERY_DAY);
  };

  return (
    <SheetBody scroll title={t('money.daily.title')}>
      <Muted>{t('money.daily.intro')}</Muted>

      <Label>{t('money.daily.meds')}</Label>
      <Card style={{ paddingVertical: 4, backgroundColor: colors.paper }}>
        {list.length === 0 && <Muted style={{ paddingVertical: 10 }}>{t('money.daily.noMeds')}</Muted>}
        {list.map((m) => (
          <MedRowEditor key={m.id} med={m} today={today} />
        ))}
      </Card>

      <Field label={t('money.daily.addMed')} value={name} onChangeText={setName} placeholder={t('money.daily.medPlaceholder')} onSubmitEditing={add} returnKeyType="done" />
      <RecurrencePicker label={t('common.frequency')} allowNone={false} rule={rule} onChange={setRule} start={today} />
      <Button label={t('money.daily.add')} icon="plus" onPress={add} disabled={!name.trim()} />

      <Label>{t('money.daily.pinned')}</Label>
      {pinned.length === 0 ? (
        <Muted>{t('money.daily.noPinned')}</Muted>
      ) : (
        pinned.map((n) => (
          <View key={n.id} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <Chip label={`${n.title || t('money.daily.list')} · ${describe(parseRule(n.rule), n.rule_start ?? today)}`} onPress={() => openNoteSheet({ id: n.id })} />
            <RemindTimeChip what={n.title || t('money.daily.theList')} value={n.remind_at} onChange={(at) => notes.setRemindAt(n.id, at)} />
          </View>
        ))
      )}
    </SheetBody>
  );
}

export const openDailySettings = () => openSheet(() => <DailySettings />);
