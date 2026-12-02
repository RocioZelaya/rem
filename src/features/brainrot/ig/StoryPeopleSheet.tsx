import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Label, Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { useIg } from './IgBridge';
import { getStoryPeople, keepStoriesOf, saveStoryPeople, searchFollowing, type IgPerson } from './inbox';

export function PersonRow({ p, on, onToggle }: { p: IgPerson; on: boolean; onToggle: () => void }) {
  return (
    <Press
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={p.username}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}
    >
      {p.avatar ? (
        <Image source={{ uri: p.avatar }} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.paperDeep }} />
      ) : (
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.blush }} />
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 14, color: colors.ink }}>{p.username}</Text>
        {!!p.name && <Muted style={{ fontSize: 12 }}>{p.name}</Muted>}
      </View>
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 12,
          borderWidth: 1.5,
          borderColor: on ? colors.rose : colors.line,
          backgroundColor: on ? colors.rose : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {on && <Icon name="check" size={14} color={colors.card} stroke={2.4} />}
      </View>
    </Press>
  );
}

/**
 * Elegir de quiénes ver stories en rem: se busca entre las cuentas que seguís.
 * Cada cambio se guarda al toque (aunque la sheet se cierre deslizando) y destildar saca la story de la fila.
 * Si se agregó a alguien, al cerrar se buscan sus stories.
 */
function StoryPeople({ onAdded }: { onAdded: () => void }) {
  const ig = useIg();
  const { close } = useSheet();
  const [chosen, setChosen] = useState<IgPerson[]>(getStoryPeople);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<IgPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const added = useRef(false);
  const onAddedRef = useRef(onAdded);

  useEffect(
    () => () => {
      if (added.current) onAddedRef.current();
    },
    [],
  );

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      searchFollowing(ig, query)
        .then((r) => alive && (setResults(r), setError(null)))
        .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [ig, query]);

  const isOn = (p: IgPerson) => chosen.some((c) => c.id === p.id);
  const toggle = (p: IgPerson) => {
    const next = isOn(p) ? chosen.filter((c) => c.id !== p.id) : [...chosen, p];
    if (!isOn(p)) added.current = true;
    setChosen(next);
    saveStoryPeople(next);
    keepStoriesOf(next.map((c) => c.id));
  };

  return (
    <SheetBody scroll title={t('ig.people.title')}>
      <Muted>{t('ig.people.intro')}</Muted>
      {chosen.length > 0 && (
        <View style={{ gap: 2 }}>
          <Label>{t('ig.people.chosen', { n: chosen.length })}</Label>
          {chosen.map((p) => (
            <PersonRow key={p.id} p={p} on onToggle={() => toggle(p)} />
          ))}
        </View>
      )}
      <Field value={query} onChangeText={setQuery} placeholder={t('ig.people.search')} autoCorrect={false} autoCapitalize="none" />
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
      {!results && !error && <ActivityIndicator color={colors.rose} />}
      {results
        ?.filter((p) => !isOn(p))
        .map((p) => (
          <PersonRow key={p.id} p={p} on={false} onToggle={() => toggle(p)} />
        ))}
      <Button
        label={t('common.done')}
        icon="check"
        onPress={close}
      />
    </SheetBody>
  );
}

export const openStoryPeople = (onAdded: () => void) => openSheet(() => <StoryPeople onAdded={onAdded} />);
