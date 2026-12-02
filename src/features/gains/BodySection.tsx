import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Button, IconButton } from '@/components/Button';
import { ChipRow } from '@/components/Chip';
import { Icon } from '@/components/Icon';
import { SoftCard } from '@/components/Layout';
import { Press } from '@/components/Press';
import { notify } from '@/components/sheets/dialogs';
import { Label, Muted } from '@/components/Text';
import { getKv, useQuery } from '@/db';
import { wellness, type Metric } from '@/db/wellness';
import type { Period } from '@/features/cycle/predict';
import { syncWellness, WELLNESS_SYNC_KEY, type WellnessResult } from '@/features/gains/health';
import { insight, latest, METRIC_ORDER, METRICS, phaseAverages, series } from '@/features/gains/summary';
import { HEALTH } from '@/features/health/copy';
import { HC_REASONS, openHealthConnectSettings } from '@/features/health/hc';
import { phaseName } from '@/features/cycle/phases';
import { t } from '@/i18n';
import { addDaysKey, fmt } from '@/lib/dates';
import { colors, fonts, motion, phaseColor, phaseInk, radius, type PhaseKey } from '@/theme/tokens';
import { Chart } from './Chart';

const reasons = (): Record<Extract<WellnessResult, { ok: false }>['reason'], string> => ({
  ...HC_REASONS,
  denied: t('cycle.body.denied'),
});

/** Qué trajo una sincronización, por tipo: sirve de diagnóstico si falta algo */
function report(r: Extract<WellnessResult, { ok: true }>) {
  const n = r.types;
  const lines = [
    t('cycle.body.reportSleep', { count: n.SleepSession }),
    t('cycle.body.reportSteps', { count: n.Steps }),
    t('cycle.body.reportRhr', { n: n.RestingHeartRate }),
    t('cycle.body.reportSkin', { label: HEALTH.body.skin, n: n.SkinTemperature }),
  ];
  const missing = Object.values(n).some((x) => x === 0);
  return `${lines.join('\n')}${missing ? t('cycle.body.missing', { how: HEALTH.body.how }) : ''}`;
}

const ranges = () => [
  { value: '7', label: t('cycle.body.days', { count: 7 }) },
  { value: '30', label: t('cycle.body.days', { count: 30 }) },
];

const LEGEND: PhaseKey[] = ['menstrual', 'folicular', 'ovular', 'lutea'];

type Prediction = Parameters<typeof series>[5];

/**
 * "cuerpo" dentro de fases (antes la tab gains): sueño, pasos, pulso y temperatura (Fitbit en Android, Apple Salud en iOS)
 * mirados junto al ciclo. Arranca siempre cerrada.
 */
export function BodySection({ today, periods, prediction }: { today: string; periods: Period[]; prediction: Prediction }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState('7');
  const [metric, setMetric] = useState<Metric>('sleep');
  const [busy, setBusy] = useState(false);
  const rows = useQuery(() => wellness.list(addDaysKey(today, -120), today), [today]);
  const lastSync = useQuery(() => getKv(WELLNESS_SYNC_KEY));

  const now = useMemo(() => latest(rows, today), [rows, today]);
  const points = useMemo(() => series(rows, metric, Number(days), today, periods, prediction), [rows, metric, days, today, periods, prediction]);
  const phrase = useMemo(() => insight(metric, phaseAverages(rows, metric, periods, prediction)), [rows, metric, periods, prediction]);
  const tint = prediction?.currentPhase;
  // las tabs quedan montadas: al salir de fases se cierra, así siempre arranca cerrada
  useFocusEffect(useCallback(() => () => setOpen(false), []));

  const summary = [now.sleep != null && METRICS.sleep.format(now.sleep), now.steps != null && t('cycle.body.steps', { n: METRICS.steps.format(now.steps) })]
    .filter(Boolean)
    .join(' · ');

  const sync = async () => {
    if (busy) return;
    setBusy(true);
    const r = await syncWellness(true);
    setBusy(false);
    if (r.ok) notify(r.days ? t('cycle.body.done') : HEALTH.body.noData, report(r));
    else notify(t('cycle.body.readFailed'), `${reasons()[r.reason]}${r.message ? `\n\n${r.message}` : ''}`);
  };

  return (
    <SoftCard>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Press
          onPress={() => setOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={summary ? t('cycle.body.titleA11y', { summary }) : t('cycle.body.title')}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}
        >
          <Text style={{ fontFamily: fonts.title, fontSize: 18, color: colors.ink }}>{t('cycle.body.title')}</Text>
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.bodySemi, fontSize: 13, color: colors.inkSoft }}>
            {summary}
          </Text>
        </Press>
        <IconButton name="sync" size={18} label={HEALTH.body.syncLabel} color={colors.inkSoft} onPress={sync} />
        <Press onPress={() => setOpen((o) => !o)} accessibilityElementsHidden importantForAccessibility="no" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: 4 }}>
          <Icon name={open ? 'up' : 'down'} size={18} color={colors.inkSoft} />
        </Press>
      </View>

      {open && (
        <Animated.View entering={FadeIn.duration(motion.sheet.duration)} exiting={FadeOut.duration(160)} style={{ gap: 12, paddingTop: 4, paddingBottom: 10 }}>
          {rows.length === 0 ? (
            <View style={{ gap: 10 }}>
              <Muted>{HEALTH.body.intro}</Muted>
              <Muted>{HEALTH.body.how}</Muted>
              <Button label={busy ? t('cycle.body.reading') : t('cycle.body.fetch')} icon="sync" onPress={sync} disabled={busy} />
              <Button label={HEALTH.cycle.open} tone="soft" onPress={() => openHealthConnectSettings()} />
            </View>
          ) : (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {METRIC_ORDER.map((m) => {
                  const on = metric === m;
                  return (
                    <Press
                      key={m}
                      onPress={() => setMetric(m)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={t('cycle.body.metricA11y', { label: METRICS[m].label, value: now[m] != null ? METRICS[m].format(now[m]!) : t('cycle.body.noValue') })}
                      style={{
                        width: '48.5%',
                        paddingVertical: 10,
                        paddingHorizontal: 12,
                        gap: 2,
                        borderRadius: 14,
                        borderWidth: 1.5,
                        borderColor: on ? (tint ? phaseInk[tint] : colors.moss) : colors.lineSoft,
                        backgroundColor: on && tint ? `${phaseColor[tint]}66` : colors.paper,
                      }}
                    >
                      <Label style={{ color: colors.inkSoft }}>{METRICS[m].label}</Label>
                      <Text style={{ fontFamily: fonts.title, fontSize: 20, color: now[m] != null ? colors.ink : colors.inkFaint }}>
                        {now[m] != null ? METRICS[m].format(now[m]!) : '—'}
                      </Text>
                    </Press>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Label>{METRICS[metric].label}</Label>
                <ChipRow small options={ranges()} value={days} onChange={setDays} />
              </View>
              <Chart points={points} format={METRICS[metric].format} />
              {prediction && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                  {LEGEND.map((p) => (
                    <View key={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: phaseColor[p] }} />
                      <Muted style={{ fontSize: 12 }}>{phaseName(p)}</Muted>
                    </View>
                  ))}
                </View>
              )}
              {phrase && (
                <View style={{ backgroundColor: phaseColor[phrase.phase], borderRadius: radius.field, paddingVertical: 10, paddingHorizontal: 12 }}>
                  <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: colors.ink }}>{phrase.text}</Text>
                </View>
              )}
              {lastSync && <Muted style={{ textAlign: 'center', fontSize: 12 }}>{HEALTH.body.lastSync} {fmt(new Date(lastSync), t('cycle.dates.dayMonthTime'))}</Muted>}
            </>
          )}
        </Animated.View>
      )}
    </SoftCard>
  );
}
