import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Card } from '@/components/Layout';
import { Press } from '@/components/Press';
import { notify } from '@/components/sheets/dialogs';
import { SheetBody } from '@/components/sheets/SheetBody';
import { openSheet } from '@/components/sheets/store';
import { Body, Label, Muted } from '@/components/Text';
import { getKv, useQuery } from '@/db';
import { periods, signs, symptoms } from '@/db/cycle';
import { recipes } from '@/db/recipes';
import { fmt, fromKey } from '@/lib/dates';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';
import { HEALTH } from '@/features/health/copy';
import { HC_REASONS, openHealthConnectSettings } from '@/features/health/hc';
import { CYCLE_SYNC_KEY, diagnoseHealthConnect, syncHealthConnect, type HcDiagnosis } from './healthConnect';
import { floImportSummary, parseFloExport } from './floExport';
import { openPeriodSheet } from './PeriodSheet';
import { useCycle } from './useCycle';

const reasons = (): Record<string, string> => ({ ...HC_REASONS, denied: t('cycle.settings.denied') });

/** Fecha con un patrón del idioma de la app */
const day = (d: Date | string, pattern: 'dayMonth' | 'shortDayMonth' | 'dayMonthTime' | 'dayMonthYear' | 'longDay' | 'rangeStart') =>
  fmt(d, t(`cycle.dates.${pattern}`));

/** Texto del diagnóstico: por tipo, cuántos registros y de qué app */
function diagnosisText(d: Extract<HcDiagnosis, { ok: true }>): string {
  // 'desconocida' es la clave que guarda countOrigins cuando el registro no dice de qué app vino
  const app = (o: string) => (/iggymedia|flo/.test(o) ? 'Flo' : o === 'desconocida' ? t('cycle.settings.unknownApp') : o);
  // en iOS no hay registros de "período" (son días de flujo): no se listan
  const lines = d.types.filter((x) => HEALTH.hasPeriodRecords || x.type !== 'MenstruationPeriod').map((x) => {
    const type = t(`cycle.settings.types.${x.type}`);
    if (x.denied) return t('cycle.settings.typeDenied', { type });
    if (!x.count) return t('cycle.settings.typeNone', { type });
    const from = Object.entries(x.origins)
      .map(([o, n]) => t('cycle.settings.fromApp', { n, app: app(o) }))
      .join(', ');
    return t('cycle.settings.typeFrom', { type, from });
  });
  const verdict = d.floPeriods
    ? t('cycle.settings.floSends')
    : d.fromFlo
      ? HEALTH.cycle.floNoPeriods
      : HEALTH.cycle.noFlo;
  const history = d.history ? '' : HEALTH.cycle.noHistory;
  return `${lines.join('\n')}\n\n${verdict}${history}`;
}

function CycleSettings() {
  const { prediction } = useCycle();
  const list = useQuery(() => periods.list().reverse());
  const lastSync = useQuery(() => getKv(CYCLE_SYNC_KEY));
  const [busy, setBusy] = useState(false);

  const sync = async () => {
    setBusy(true);
    const r = await syncHealthConnect();
    setBusy(false);
    if (r.ok) {
      if (r.periods)
        notify(
          t('cycle.settings.done'),
          r.signs
            ? t('cycle.settings.foundWithSigns', { periods: r.periods, flowDays: r.flowDays, signs: r.signs })
            : t('cycle.settings.found', { periods: r.periods, flowDays: r.flowDays }),
        );
      else await check();
    } else notify(t('cycle.settings.syncFailed'), `${reasons()[r.reason]}${r.message ? `\n\n${r.message}` : ''}`);
  };

  const check = async () => {
    setBusy(true);
    const d = await diagnoseHealthConnect();
    setBusy(false);
    if (d.ok) notify(d.floPeriods ? HEALTH.cycle.check : t('cycle.settings.noPeriodsFound'), diagnosisText(d));
    else notify(t('cycle.settings.checkFailed'), `${reasons()[d.reason]}${d.message ? `\n\n${d.message}` : ''}`);
  };

  const importFlo = async () => {
    // el JSON del export o su res.txt (mismo contenido en texto)
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
    if (res.canceled) return;
    try {
      const data = parseFloExport(await new File(res.assets[0].uri).text());
      // se reemplaza solo lo que vino de Flo: lo anotado en rem (symptom_logs, señales 'manual') no se toca
      if (data.periods.length) periods.replaceFromFlo(data.periods);
      if (data.symptoms.length) symptoms.replace(data.symptoms);
      if (data.signs.length) signs.replace('flo', data.signs);
      const found = data.periods.length || data.symptoms.length || data.signs.length;
      notify(
        found ? t('cycle.settings.floLoaded') : t('cycle.settings.floUnknown'),
        found ? floImportSummary(data) : t('cycle.settings.floBadFormat'),
      );
    } catch (e) {
      notify(t('cycle.settings.cantRead'), e instanceof Error ? e.message : String(e));
    }
  };

  const importRecipes = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
    if (res.canceled) return;
    try {
      const n = recipes.importJson(await new File(res.assets[0].uri).text());
      notify(t('cycle.settings.recipesImported'), n ? t('cycle.settings.recipesAdded', { n }) : t('cycle.settings.noNewRecipes'));
    } catch (e) {
      notify(t('cycle.settings.cantRead'), e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <SheetBody scroll title={t('cycle.settings.title')}>
      <Card style={{ gap: 10, backgroundColor: colors.paper }}>
        <Label>{t('cycle.settings.floData')}</Label>
        <Muted>{HEALTH.cycle.intro}</Muted>
        <Button label={busy ? t('cycle.settings.reading') : HEALTH.cycle.sync} icon="sync" onPress={sync} disabled={busy} />
        <Button label={HEALTH.cycle.check} tone="soft" icon="search" onPress={check} disabled={busy} />
        <Button label={HEALTH.cycle.open} tone="soft" onPress={() => openHealthConnectSettings()} />
        <Muted>{HEALTH.cycle.symptoms}</Muted>
        <Button label={t('cycle.settings.importFlo')} tone="soft" icon="drop" onPress={importFlo} />
        {lastSync && <Muted>{t('cycle.settings.lastSync', { date: day(new Date(lastSync), 'dayMonthTime') })}</Muted>}
      </Card>

      {prediction && (
        <Card style={{ gap: 4, backgroundColor: colors.paper }}>
          <Label>{t('cycle.settings.calc')}</Label>
          <Body>{t('cycle.settings.avgCycle', { n: prediction.cycleLength })}</Body>
          <Body>{t('cycle.settings.avgPeriod', { n: prediction.periodLength })}</Body>
          <Body>
            {t('cycle.settings.next', { date: day(prediction.nextPeriod, 'longDay') })}
            {prediction.cycleSd > 0
              ? t('cycle.settings.nextRange', { from: day(prediction.nextEarliest, 'rangeStart'), to: day(prediction.nextLatest, 'dayMonth') })
              : ''}
          </Body>
          <Body>
            {t('cycle.settings.luteal', { n: prediction.luteal })}
            {prediction.ovulationsDetected
              ? t('cycle.settings.lutealMeasured', { n: prediction.ovulationsDetected })
              : t('cycle.settings.lutealEstimated')}
          </Body>
          <Body>
            {t('cycle.settings.fertile', { from: day(prediction.fertileStart, 'shortDayMonth'), to: day(prediction.fertileEnd, 'shortDayMonth') })}
          </Body>
          {prediction.status === 'estimated' && <Muted>{t('cycle.settings.oneRecord')}</Muted>}
          <Muted>{t('cycle.settings.weights', { signs: HEALTH.cycle.signs })}</Muted>
        </Card>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Label>{t('cycle.settings.records')}</Label>
        <Button label={t('cycle.settings.add')} icon="plus" tone="soft" onPress={() => openPeriodSheet()} />
      </View>
      {list.length === 0 && <Muted>{t('cycle.settings.noRecords')}</Muted>}
      {list.length > 0 && <Muted>{t('cycle.settings.tapRecord')}</Muted>}
      {list.slice(0, 12).map((p) => (
        <Press
          key={p.id}
          onPress={() => openPeriodSheet(p.id)}
          accessibilityRole="button"
          accessibilityHint={t('cycle.settings.fixHint')}
          style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}
        >
          <Body style={{ flex: 1 }}>
            {day(fromKey(p.start_date), 'dayMonthYear')}
            {p.end_date ? ` → ${day(fromKey(p.end_date), 'shortDayMonth')}` : t('cycle.settings.ongoing')}
          </Body>
          <Muted>{p.source === 'manual' ? t('cycle.settings.manual') : 'Flo'}</Muted>
        </Press>
      ))}

      <Label>{t('cycle.settings.recipes')}</Label>
      <Muted>{t('cycle.settings.recipesHelp')}</Muted>
      <Button label={t('cycle.settings.importRecipes')} tone="soft" onPress={importRecipes} />
    </SheetBody>
  );
}

export const openCycleSheet = () => openSheet(() => <CycleSettings />);
