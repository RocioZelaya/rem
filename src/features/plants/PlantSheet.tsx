import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { ChipRow, type ChipOption } from '@/components/Chip';
import { Field } from '@/components/Field';
import { Card, Toggle } from '@/components/Layout';
import { Press } from '@/components/Press';
import { notify } from '@/components/sheets/dialogs';
import { EditButton } from '@/components/sheets/edit';
import { useDirty, useDismissGuard } from '@/components/sheets/guard';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Body, Label, Muted } from '@/components/Text';
import { offerUndo } from '@/components/UndoToast';
import { useQuery } from '@/db';
import { plants } from '@/db/plants';
import { decimal, t } from '@/i18n';
import { diffDays, fmt, useToday } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';
import { daylightHours, FACINGS, facingFit, facingLabel, isFacing, SEASONS, seasonLabel, seasonOf, windowTip, type Facing } from './care';
import { searchSpecies, type Species } from './catalog';
import { seedText } from './seedText';
import { locate, refreshWeather, usePlace } from './place';
import { usePlantStatuses } from './status';
import { whenLabel } from './summary';

export { whenLabel };

/** 🐱 apta / ⚠ tóxica para gatos */
export function CatsBadge({ cats }: { cats: Species['cats'] | null }) {
  if (!cats) return null;
  const safe = cats === 'safe';
  return (
    <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: safe ? colors.mossDeep : colors.clayInk }}>
      {safe ? t('plants.cats.badgeSafe') : t('plants.cats.badgeToxic')}
    </Text>
  );
}

/** Marca el riego de hoy con deshacer */
export const waterToday = (id: string, name: string, today: string) => offerUndo(t('plants.watered', { name }), plants.water(id, today));

/** Horas como se escriben en el idioma: "14", "14,3" / "14.3" */
const hoursText = (h: number) => decimal(h, Number.isInteger(h) ? 0 : 1);

/** Ficha de una planta: gatos, luz por estación según dónde estás, riego y su historial */
function PlantCard({ id }: { id: string }) {
  const { close } = useSheet();
  const today = useToday();
  const place = usePlace();
  const status = usePlantStatuses(today).find((s) => s.plant.id === id);
  const history = useQuery(() => plants.waterings(id), [id]);
  if (!status) return null;
  const { plant, species, every, last, inDays, rained, hot, facing, shift } = status;
  const south = place.lat < 0;
  const season = seasonOf(today, south);

  return (
    <SheetBody scroll title={plant.name}>
      {species && (
        <Muted style={{ marginTop: -10 }}>
          {species.scientific}
          {plant.outdoor ? t('plants.sheet.outdoor') : t('plants.sheet.indoor')}
        </Muted>
      )}

      <Card style={{ gap: 6, backgroundColor: colors.paper }}>
        <Label>{t('plants.sheet.water')}</Label>
        <Body>
          {plant.last_watered ? t('plants.sheet.lastWatered', { when: whenLabel(diffDays(last, today)) }) : t('plants.sheet.neverWatered')}
          {t('plants.sheet.every', { every, season: seasonLabel(season) })}
        </Body>
        <Text style={{ fontFamily: fonts.title, fontSize: 18, color: inDays <= 0 ? colors.roseInk : colors.ink }}>
          {inDays <= 0
            ? t('plants.sheet.dueToday')
            : t('plants.sheet.nextWater', { when: whenLabel(inDays), date: fmt(status.due, t('plants.sheet.nextWaterDate')) })}
        </Text>
        {rained && <Muted>{t('plants.sheet.rained', { date: fmt(rained, t('plants.sheet.rainedDate')) })}</Muted>}
        {hot && <Muted>{t('plants.sheet.hot')}</Muted>}
        {facing && shift !== 0 && (
          <Muted>{t(shift < 0 ? 'plants.sheet.facingSooner' : 'plants.sheet.facingLater', { dir: facingLabel(facing) })}</Muted>
        )}
        <Button label={t('plants.sheet.wateredToday')} icon="drop" onPress={() => waterToday(plant.id, plant.name, today)} disabled={plant.last_watered === today} />
        {history.length > 1 && (
          <Muted>{t('plants.sheet.before', { dates: history.slice(1, 6).map((d) => fmt(d, t('plants.sheet.historyDate'))).join(' · ') })}</Muted>
        )}
      </Card>

      {species && (
        <Card style={{ gap: 6, backgroundColor: species.cats === 'safe' ? colors.sageWash : colors.blush }}>
          <Label>{t('plants.sheet.cats')}</Label>
          <Body>
            {species.cats === 'safe' ? t('plants.cats.safe') : t('plants.cats.toxic')} · {seedText(species.catsNote)}
          </Body>
          <Muted style={{ fontSize: 12 }}>{t('plants.catalogSource')}</Muted>
        </Card>
      )}

      {species && (
        <Card style={{ gap: 8, backgroundColor: colors.paper }}>
          <Label>{t('plants.sheet.light')}</Label>
          {SEASONS.map((s) => (
            <View key={s} style={{ flexDirection: 'row', gap: 8, opacity: s === season ? 1 : 0.6 }}>
              <Text style={{ width: 82, fontFamily: s === season ? fonts.bodyBold : fonts.bodySemi, fontSize: 14, color: colors.ink }}>
                {seasonLabel(s)}
              </Text>
              <Body style={{ flex: 1, fontSize: 14 }}>{seedText(species.light[s])}</Body>
            </View>
          ))}
          <Muted>
            {t('plants.sheet.daylight', { city: place.city ?? t('plants.sheet.yourArea'), hours: hoursText(daylightHours(place.lat, today)), tip: windowTip(species, south) })}
            {species.sunHours.max > 0 ? t('plants.sheet.sunMax', { hours: species.sunHours.max }) : ''}.
          </Muted>
          {facing ? (
            <>
              <Body style={{ fontSize: 14 }}>{t('plants.sheet.facing', { dir: facingLabel(facing) })}</Body>
              {facingFit(species, facing, south) && (
                <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: colors.roseInk }}>{facingFit(species, facing, south)}</Text>
              )}
            </>
          ) : (
            <Muted style={{ fontSize: 12 }}>{t('plants.sheet.facingUnknown')}</Muted>
          )}
          {!place.gps && (
            <Press onPress={useMyLocation} accessibilityRole="button">
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.moss }}>{t('plants.sheet.useLocation')}</Text>
            </Press>
          )}
        </Card>
      )}

      <EditButton onPress={() => openPlantForm({ id: plant.id })} />
      <Button
        label={t('common.delete')}
        tone="soft"
        icon="trash"
        onPress={() => {
          offerUndo(t('plants.deleted', { name: plant.name }), plants.remove(plant.id));
          close();
        }}
      />
    </SheetBody>
  );
}

export const openPlantSheet = (id: string) => openSheet(() => <PlantCard id={id} />);

/** Pide la ubicación y trae el clima de ahí; si la ubicación está apagada, avisa */
async function useMyLocation() {
  try {
    const p = await locate();
    if (!p.gps) return notify(t('plants.sheet.noLocation'), t('plants.sheet.noPermission'));
    await refreshWeather(true);
  } catch {
    notify(t('plants.sheet.noLocation'), t('plants.sheet.locationOff'));
  }
}

/** Agregar (buscando en el catálogo o a mano) o editar una planta */
function PlantForm({ id }: { id?: string }) {
  const { close } = useSheet();
  const row = id ? plants.get(id) : null;
  const [query, setQuery] = useState('');
  const [species, setSpecies] = useState<Species | null>(null);
  const [name, setName] = useState(row?.name ?? '');
  const [outdoor, setOutdoor] = useState(!!row?.outdoor);
  const [days, setDays] = useState(row?.water_days ? String(row.water_days) : '');
  const [facing, setFacing] = useState<Facing | null>(isFacing(row?.facing) ? row.facing : null);
  const manual = row ? !row.species_id : !species;
  const results = query.trim() ? searchSpecies(query).slice(0, 8) : [];

  const pick = (s: Species) => {
    setSpecies(s);
    setName(s.name);
    setOutdoor(s.outdoor);
    setQuery('');
  };

  const save = () => {
    const waterDays = manual ? Math.max(1, Math.round(Number(days)) || 7) : null;
    const n = name.trim() || species?.name || t('plants.form.defaultName');
    if (row) plants.update(row.id, { name: n, outdoor, waterDays: row.species_id ? row.water_days : waterDays, facing });
    else plants.add({ speciesId: species?.id ?? null, name: n, outdoor, waterDays, facing });
    close();
  };

  // DIS-10: cerrar deslizando, tocando afuera o con atrás guarda (si todavía no hay planta ni nombre, pregunta)
  const canSave = !!row || !!species || !!name.trim();
  const dirty = useDirty({ species: species?.id ?? null, name, outdoor, days, facing });
  useDismissGuard({ dirty, save: canSave ? save : null, saved: t('plants.form.saved') });

  return (
    <SheetBody scroll title={row ? t('plants.form.editTitle') : t('plants.form.newTitle')}>
      {!row && !species && (
        <>
          <Field label={t('plants.form.which')} value={query} onChangeText={setQuery} placeholder={t('plants.form.whichPlaceholder')} autoCorrect={false} />
          {results.map((s) => (
            <Press
              key={s.id}
              onPress={() => pick(s)}
              accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, borderBottomWidth: 1, borderBottomColor: colors.lineSoft }}
            >
              <View style={{ flex: 1 }}>
                <Body>{s.name}</Body>
                <Muted style={{ fontSize: 12 }}>{s.scientific}</Muted>
              </View>
              <CatsBadge cats={s.cats} />
            </Press>
          ))}
          {query.trim() !== '' && results.length === 0 && <Muted>{t('plants.form.notFound')}</Muted>}
        </>
      )}
      {species && (
        <Card style={{ gap: 4, backgroundColor: colors.paper }}>
          <Body>
            {species.name} · <Text style={{ color: colors.inkSoft }}>{species.scientific}</Text>
          </Body>
          <CatsBadge cats={species.cats} />
          <Press onPress={() => setSpecies(null)} accessibilityRole="button">
            <Text style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.moss }}>{t('plants.form.pickOther')}</Text>
          </Press>
        </Card>
      )}
      <Field label={t('plants.form.name')} value={name} onChangeText={setName} placeholder={t('plants.form.namePlaceholder')} />
      {manual && (
        <Field label={t('plants.form.everyDays')} value={days} onChangeText={setDays} keyboardType="number-pad" placeholder="7" />
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Body>{t('plants.form.outdoor')}</Body>
        <Toggle value={outdoor} onChange={setOutdoor} label={t('plants.form.outdoorA11y')} />
      </View>
      <Body>{t(outdoor ? 'plants.form.facingOutdoor' : 'plants.form.facing')}</Body>
      <ChipRow small options={facingOptions()} value={facing ?? 'none'} onChange={(v) => setFacing(v === 'none' ? null : v)} />
      <Muted style={{ fontSize: 12, marginTop: -4 }}>{t('plants.form.facingHint')}</Muted>
      {!row && <Muted>{t('plants.form.countFromToday')}</Muted>}
      <Button label={t('common.save')} icon="check" onPress={save} disabled={!canSave} />
    </SheetBody>
  );
}

/** Chips de orientación: las 8 y "no sé" (PLA-06) */
const facingOptions = (): ChipOption<Facing | 'none'>[] => [
  ...FACINGS.map((f) => ({ value: f, label: facingLabel(f) })),
  { value: 'none', label: t('plants.form.facingNone') },
];

export const openPlantForm = (opts: { id?: string } = {}) => openSheet(() => <PlantForm id={opts.id} />);
