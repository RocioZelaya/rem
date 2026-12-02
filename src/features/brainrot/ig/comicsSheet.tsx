import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Label, Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';
import { setComicPeople, useComics } from './comics';
import { useIg } from './IgBridge';
import { searchFollowing, type IgPerson } from './inbox';
import { PersonRow } from './StoryPeopleSheet';

/**
 * Elegir las cuentas de cómics (IG-20), igual que las de stories: se busca entre quienes seguís,
 * cada tilde se guarda al instante (aunque la sheet se cierre deslizando) y, si agregaste a alguien, al cerrar se leen sus posts.
 */
function ComicPeople({ onAdded }: { onAdded: () => void }) {
  const ig = useIg();
  const { close } = useSheet();
  const chosen = useComics((s) => s.people);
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
    if (!isOn(p)) added.current = true;
    setComicPeople(isOn(p) ? chosen.filter((c) => c.id !== p.id) : [...chosen, p]);
  };

  return (
    <SheetBody scroll title={t('ig.comics.chooseTitle')}>
      <Muted>{t('ig.comics.chooseIntro')}</Muted>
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
      <Button label={t('common.done')} icon="check" onPress={close} />
    </SheetBody>
  );
}

export const openComicPeople = (onAdded: () => void) => openSheet(() => <ComicPeople onAdded={onAdded} />);
