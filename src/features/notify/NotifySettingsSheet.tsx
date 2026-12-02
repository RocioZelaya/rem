import type { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { ChipRow } from '@/components/Chip';
import { PickerButton, pickTime } from '@/components/DateTimeFields';
import { Card, Toggle } from '@/components/Layout';
import { SheetBody } from '@/components/sheets/SheetBody';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { disableNotify, enableNotify } from './enable';
import { REMIND_OPTIONS, remindLabel, setPrefs, usePrefs, type NotifyPrefs } from './prefs';

/**
 * NTF-04: en Android un servicio en primer plano revisa cada minuto (SYN-03); iOS no tiene servicios:
 * con rem cerrada solo corre la tarea de fondo cuando iOS quiere (puede tardar horas).
 */
const igHint = () => (Platform.OS === 'ios' ? t('notify.settings.igHintIos') : t('notify.settings.igHintAndroid'));

/** Una fila: nombre, explicación corta y su interruptor; abajo, los ajustes cuando está prendido */
function Row({ k, title, hint, on, children }: { k: keyof NotifyPrefs; title: string; hint: string; on: boolean; children?: ReactNode }) {
  return (
    <View style={{ gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Muted style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: colors.ink }}>{title}</Muted>
          <Muted style={{ fontSize: 13 }}>{hint}</Muted>
        </View>
        <Toggle label={title} value={on} onChange={(v) => (v ? enableNotify(k) : disableNotify(k))} />
      </View>
      {on && children}
    </View>
  );
}

const daysBefore = () =>
  [0, 1, 2, 3, 5].map((d) => ({ value: String(d), label: d === 0 ? t('notify.settings.sameDay') : t('notify.settings.daysBefore', { count: d }) }));

function NotifySettings() {
  const p = usePrefs();
  return (
    <SheetBody scroll title={t('notify.settings.title')}>
      <Muted>{t('notify.settings.intro')}</Muted>
      <Card style={{ paddingVertical: 2, backgroundColor: colors.paper }}>
        <Row k="fridgle" title={t('notify.settings.fridgle')} hint={t('notify.settings.fridgleHint')} on={p.fridgle.on}>
          <PickerButton label={t('notify.settings.time')} value={p.fridgle.at} onPress={() => pickTime(p.fridgle.at, (at) => setPrefs('fridgle', { at }))} />
        </Row>
        <Row k="calendar" title={t('notify.settings.calendar')} hint={t('notify.settings.calendarHint')} on={p.calendar.on}>
          <ChipRow
            small
            options={REMIND_OPTIONS.filter((o) => o.value !== null).map((o) => ({ value: String(o.value), label: remindLabel(o.value, false) }))}
            value={String(p.calendar.defaultRemind)}
            onChange={(v) => setPrefs('calendar', { defaultRemind: Number(v) })}
          />
        </Row>
        <Row k="dailies" title={t('notify.settings.dailies')} hint={t('notify.settings.dailiesHint')} on={p.dailies.on} />
        <Row k="ig" title={t('notify.settings.ig')} hint={igHint()} on={p.ig.on} />
        <Row k="plants" title={t('notify.settings.plants')} hint={t('notify.settings.plantsHint')} on={p.plants.on}>
          <PickerButton label={t('notify.settings.time')} value={p.plants.at} onPress={() => pickTime(p.plants.at, (at) => setPrefs('plants', { at }))} />
        </Row>
        <Row k="cycle" title={t('notify.settings.cycle')} hint={t('notify.settings.cycleHint')} on={p.cycle.on}>
          <ChipRow small options={daysBefore()} value={String(p.cycle.daysBefore)} onChange={(v) => setPrefs('cycle', { daysBefore: Number(v) })} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Muted style={{ fontSize: 14, color: colors.ink }}>{t('notify.settings.ovulation')}</Muted>
            <Toggle label={t('notify.settings.ovulation')} value={p.cycle.ovulation} onChange={(ovulation) => setPrefs('cycle', { ovulation })} />
          </View>
        </Row>
      </Card>
    </SheetBody>
  );
}

export const openNotifySettings = () => openSheet(() => <NotifySettings />);
