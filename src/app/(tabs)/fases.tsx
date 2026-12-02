import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton } from '@/components/Button';
import { pickDate } from '@/components/DateTimeFields';
import { offerUndo } from '@/components/UndoToast';
import { Chip, PhaseChips } from '@/components/Chip';
import { Collapsible } from '@/components/Collapsible';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { EmptyState, ScreenBg, ScreenHeader, SoftCard } from '@/components/Layout';
import { Press } from '@/components/Press';
import { Label, Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { notes } from '@/db/notes';
import { recipes } from '@/db/recipes';
import { openCycleSheet } from '@/features/cycle/CycleSheet';
import { MoonSvg } from '@/features/cycle/MoonSvg';
import { moonInfo } from '@/features/cycle/moon';
import { phaseInfo, phaseName } from '@/features/cycle/phases';
import { phaseFinder } from '@/features/cycle/notePhase';
import { useCycle } from '@/features/cycle/useCycle';
import { topSymptoms, withManual } from '@/features/cycle/floExport';
import { dayLogs, periods, symptoms } from '@/db/cycle';
import { loadDayLog, openSymptomSheet } from '@/features/cycle/SymptomSheet';
import { logLabels } from '@/features/cycle/symptoms';
import { riskLines } from '@/features/cycle/risk';
import { deletePeriod, editPeriod, startPeriod } from '@/features/cycle/actions';
import { NoteCard, RecipeCard, CARD_HEIGHT } from '@/features/notes/NoteCard';
import { addSomething, openNoteSheet } from '@/features/notes/NoteSheet';
import { categories, categoryLabel, filterRecipes } from '@/features/recipes/filter';
import { openRecipeSheet } from '@/features/recipes/RecipeSheet';
import { t } from '@/i18n';
import { fmt, fromKey } from '@/lib/dates';
import { colors, fonts, PHASE_CHIP_ORDER, phaseColor, phaseInk, type PhaseKey, radius, TAB_BAR_SPACE, type as typeScale } from '@/theme/tokens';
import { useTabTop } from '@/lib/useTabTop';
import { Pet } from '@/features/pet/Pet';
import { BodySection } from '@/features/gains/BodySection';
import { useSwipeChips } from '@/features/nav/swipe';

/** "me vino" / "terminó": anotar la regla en un toque (hoy) o eligiendo el día */
function PeriodButtons({ today }: { today: string }) {
  const open = useQuery(() => periods.open(today), [today]);
  const startOn = (d: string) => {
    const id = startPeriod(d);
    offerUndo(t('cycle.period.logged'), () => deletePeriod(id));
  };
  const endOn = (d: string) => open && offerUndo(t('cycle.period.endLogged'), editPeriod(open.id, open.start_date, d));
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
      {open ? (
        <>
          <Button label={t('cycle.period.endedToday')} icon="check" onPress={() => endOn(today)} />
          <Button
            label={t('cycle.period.otherDay')}
            tone="soft"
            onPress={() => open && pickDate(today, endOn, t('cycle.period.lastDay'), { minDate: open.start_date, maxDate: today })}
          />
        </>
      ) : (
        <>
          <Button label={t('cycle.period.startedToday')} icon="drop" onPress={() => startOn(today)} />
          <Button label={t('cycle.period.otherDay')} tone="soft" onPress={() => pickDate(today, startOn, t('cycle.period.firstDay'), { maxDate: today })} />
        </>
      )}
    </View>
  );
}

/** "¿cómo te sentís hoy?" (FAS-14); si ya anotaste, lo resume: "hoy: cólicos, sensible" */
function SymptomButton({ today }: { today: string }) {
  const labels = useQuery(() => logLabels(loadDayLog(today)), [today]);
  const shown = labels.length > 2 ? `${labels.slice(0, 2).join(', ')}…` : labels.join(', ');
  return (
    <View style={{ alignItems: 'center', marginTop: -6 }}>
      <Button
        label={labels.length ? t('cycle.symptoms.today', { list: shown }) : t('cycle.symptoms.ask')}
        tone="soft"
        icon={labels.length ? 'check' : 'heart'}
        onPress={() => openSymptomSheet(today, today)}
      />
    </View>
  );
}

function headline(days: number) {
  if (days > 1) return t('cycle.screen.expectedIn', { days });
  if (days === 1) return t('cycle.screen.expectedTomorrow');
  if (days === 0) return t('cycle.screen.expectedToday');
  return t('cycle.screen.late', { count: -days });
}

function AddSlot({ onPress }: { onPress: () => void }) {
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('cycle.screen.addA11y')}
      style={{
        height: CARD_HEIGHT,
        borderRadius: 16,
        borderWidth: 1.5,
        borderStyle: 'dashed',
        borderColor: '#CFC5B2',
        backgroundColor: 'rgba(255,253,246,0.5)',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
      }}
    >
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 32,
          backgroundColor: 'rgba(255,253,246,0.8)',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="plus" size={30} color={colors.inkSoft} />
      </View>
      <Muted>{t('cycle.screen.addSlot')}</Muted>
    </Press>
  );
}

/** Grilla de dos columnas sin arrastre */
function Grid({ children }: { children: React.ReactNode[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
      {children.map((c, i) => (
        <View key={i} style={{ width: '47.5%' }}>
          {c}
        </View>
      ))}
    </View>
  );
}

export default function PhasesScreen() {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  useTabTop(() => scrollRef.current?.scrollTo({ y: 0, animated: true }));
  const { today, prediction, risk, periods: periodList } = useCycle();
  const warnings = riskLines(risk);
  const moon = useMemo(() => moonInfo(fromKey(today)), [today]);
  const currentPhase = prediction?.currentPhase;
  const [phase, setPhase] = useState<PhaseKey>(currentPhase ?? 'folicular');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [onlyFav, setOnlyFav] = useState(false);
  // deslizar recorre las fases y en el borde cambia de sección (NAV-07)
  useSwipeChips(PHASE_CHIP_ORDER, phase, setPhase);

  useEffect(() => {
    if (currentPhase) setPhase(currentPhase);
  }, [currentPhase]);

  useEffect(() => {
    setCategory(null);
    setQuery('');
  }, [phase]);

  // NOT-09: lo marcado "mostrar en fases", en la fase del día en que se escribió
  const phaseOf = useMemo(() => phaseFinder(periodList, prediction ?? null), [periodList, prediction]);
  const shownNotes = useQuery(notes.inPhases);
  const phaseNotes = useMemo(() => shownNotes.filter((n) => phaseOf(n) === phase), [shownNotes, phaseOf, phase]);
  const phaseRecipes = useQuery(() => recipes.byPhase(phase), [phase]);
  const kinds = useMemo(() => categories(phaseRecipes), [phaseRecipes]);
  const shown = useMemo(
    () => filterRecipes(phaseRecipes, { query, category, onlyFavorites: onlyFav }),
    [phaseRecipes, query, category, onlyFav],
  );
  const filtering = !!query.trim() || !!category || onlyFav;
  const info = phaseInfo(phase);
  // lo importado de Flo + lo anotado en rem, unificado por etiqueta (FAS-03)
  const symptomList = useQuery(() => withManual(symptoms.list(), dayLogs.symptoms()));
  const usual = useMemo(() => topSymptoms(phase, symptomList, periodList, prediction ?? null), [phase, symptomList, periodList, prediction]);

  return (
    <ScreenBg>
      <ScrollView ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + TAB_BAR_SPACE + 20, gap: 14 }}
      >
        <ScreenHeader
          title={t('cycle.screen.title')}
          pet={<Pet scene="fases" />}
          right={<IconButton name="gear" label={t('cycle.screen.settingsA11y')} color={colors.inkSoft} onPress={openCycleSheet} />}
        />

        <View style={{ alignItems: 'center', justifyContent: 'center', minHeight: 250 }}>
          <View style={{ position: 'absolute' }}>
            <MoonSvg info={moon} size={250} opacity={0.8} />
          </View>
          <Animated.View entering={FadeIn.duration(500)} style={{ alignItems: 'center', paddingHorizontal: 28, gap: 6 }}>
            {prediction ? (
              <>
                <Text style={[typeScale.hero, { color: colors.ink, textAlign: 'center' }]}>
                  {prediction.paused
                    ? t('cycle.risk.positive', { date: fmt(prediction.paused, t('cycle.dates.dayMonth')) })
                    : headline(prediction.daysUntilNext)}
                </Text>
                <Label style={{ color: colors.ink, textAlign: 'center' }}>
                  {t('cycle.screen.dayOfCycle', { day: prediction.dayOfCycle, length: prediction.cycleLength, phase: phaseName(prediction.currentPhase) })}
                </Label>
                <Muted style={{ textAlign: 'center' }}>
                  {t('cycle.screen.ovulation', { date: fmt(prediction.ovulation, t('cycle.dates.dayMonth')) })}
                  {prediction.paused
                    ? t('cycle.risk.paused')
                    : prediction.daysUntilNext < 0
                    ? t('cycle.screen.wasExpected', { date: fmt(prediction.nextPeriod, t('cycle.dates.dayMonth')) })
                    : prediction.cycleSd > 0
                      ? t('cycle.screen.nextBetween', {
                          from: fmt(prediction.nextEarliest, t('cycle.dates.rangeStart')),
                          to: fmt(prediction.nextLatest, t('cycle.dates.dayMonth')),
                        })
                      : t('cycle.screen.next', { date: fmt(prediction.nextPeriod, t('cycle.dates.dayMonth')) })}
                  {prediction.status === 'estimated' ? t('cycle.screen.estimated') : ''}
                </Muted>
                {warnings.map((w) => (
                  <Text key={w} style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.roseInk, textAlign: 'center' }}>
                    {w}
                  </Text>
                ))}
              </>
            ) : (
              <>
                <Text style={[typeScale.hero, { color: colors.ink, textAlign: 'center' }]}>{t('cycle.screen.unknown')}</Text>
                <Button label={t('cycle.screen.connect')} tone="soft" onPress={openCycleSheet} />
              </>
            )}
          </Animated.View>
        </View>
        <Muted style={{ textAlign: 'center', marginTop: -6 }}>
          {t('cycle.moon.line', { name: moon.name, pct: Math.round(moon.illumination * 100) })}
        </Muted>

        <PeriodButtons today={today} />
        <SymptomButton today={today} />

        {/* cuerpo (antes la tab gains): siempre cerrada al entrar */}
        <BodySection today={today} periods={periodList} prediction={prediction ?? null} />

        <PhaseChips center scroll value={phase} onChange={(p) => p && setPhase(p)} />

        <Animated.View key={phase} entering={FadeInDown.duration(220)} style={{ gap: 12 }}>
          <View style={{ backgroundColor: phaseColor[phase], borderRadius: radius.field, padding: 12, gap: 2 }}>
            <Text style={{ fontFamily: fonts.title, fontSize: 15, color: phaseInk[phase] }}>
              {info.name} · {info.days}
            </Text>
            <Muted style={{ color: colors.ink }}>{info.note}</Muted>
            {usual.length > 0 && (
              <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.ink, marginTop: 2 }}>
                {t('cycle.screen.usual', { list: usual.map((u) => u.name).join(', ') })}
              </Text>
            )}
          </View>

          <Grid>
            {[
              <AddSlot key="add" onPress={() => addSomething(phase, true)} />,
              ...phaseNotes.map((n) => (
                <Press
                  key={n.id}
                  onPress={() => openNoteSheet({ id: n.id })}
                  accessibilityRole="button"
                  accessibilityLabel={n.title || t('cycle.screen.note')}
                >
                  <NoteCard note={n} />
                </Press>
              )),
            ]}
          </Grid>

          {/* las recetas arrancan cerradas: son muchas y tapaban las notas */}
          <SoftCard>
          <Collapsible title={t('cycle.screen.recipes')} right={String(phaseRecipes.length)} level={1}>
            <View style={{ gap: 12, paddingTop: 4 }}>
              <Field
                label={t('cycle.screen.filterLabel')}
                value={query}
                onChangeText={setQuery}
                placeholder={t('cycle.screen.filterPlaceholder')}
                returnKeyType="search"
                autoCorrect={false}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {kinds.map((c) => (
                  <Chip
                    key={c}
                    small
                    label={categoryLabel(c)}
                    active={category === c}
                    onPress={() => setCategory((cur) => (cur === c ? null : c))}
                  />
                ))}
                <Chip
                  small
                  label={onlyFav ? t('cycle.screen.favoritesOn') : t('cycle.screen.favoritesOff')}
                  active={onlyFav}
                  color={colors.blushDeep}
                  ink={colors.roseInk}
                  onPress={() => setOnlyFav((v) => !v)}
                />
              </View>
              <Grid>
                {shown.map((r) => (
                  <Press key={r.id} onPress={() => openRecipeSheet({ id: r.id })} accessibilityRole="button" accessibilityLabel={r.title}>
                    <RecipeCard recipe={r} />
                  </Press>
                ))}
              </Grid>
              {filtering && shown.length === 0 && (
                <EmptyState title={t('cycle.screen.noRecipesTitle')} hint={t('cycle.screen.noRecipesHint')} />
              )}
            </View>
          </Collapsible>
          </SoftCard>
        </Animated.View>
      </ScrollView>
    </ScreenBg>
  );
}
