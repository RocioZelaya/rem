import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { ChipRow, type ChipOption } from '@/components/Chip';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Label } from '@/components/Text';
import { getKvJson, setKv, useQuery } from '@/db';
import { t } from '@/i18n';
import { colors, radius } from '@/theme/tokens';
import { DEFAULT_FILTERS, filtersActive, folderLabel, FILTERS_KEY, readFilters, SORT_KEYS, storedFilters, UNREAD_SORT_KEYS, type KindleFilters, type SortKey } from './filters';
import { useRoots } from './connection';
import { prettyFolder } from './scan';

/*
 * KIN-09: buscar, filtrar por ubicación y ordenar lecturas. Se recuerda en kv y se aplica a la estantería elegida.
 * La ubicación son las categorías grandes (primer nivel de cada carpeta con libros); elegir una pasa la pantalla
 * a modo carpeta (KIN-10) y cierra la sheet.
 */

export const getFilters = () => readFilters(getKvJson<unknown>(FILTERS_KEY, {}));
export const useFilters = () => useQuery(getFilters);
export const saveFilters = (f: Partial<KindleFilters>) => setKv(FILTERS_KEY, storedFilters({ ...getFilters(), ...f }));
export const clearFilters = () => setKv(FILTERS_KEY, storedFilters(DEFAULT_FILTERS));

/** Lo que vale en esta estantería: en "sin leer" no se ordena por reseña ni progreso (queda el orden por defecto) */
export const effectiveFilters = (f: KindleFilters, unread: boolean): KindleFilters =>
  unread && !UNREAD_SORT_KEYS.includes(f.sort) ? { ...f, sort: DEFAULT_FILTERS.sort } : f;

const SORT_LABEL: Record<SortKey, () => string> = {
  default: () => t('kindle.filters.default'),
  recent: () => t('kindle.filters.recent'),
  rating: () => t('kindle.filters.rating'),
  title: () => t('kindle.filters.titleSort'),
  author: () => t('kindle.filters.author'),
  progress: () => t('kindle.filters.progress'),
};

const ALL = '__all__';

/** `folders`: las categorías grandes de lo que hay (`categoriesOf`) */
function FilterBody({ unread, folders }: { unread: boolean; folders: string[] }) {
  const { close } = useSheet();
  const roots = useRoots();
  const saved = useFilters();
  const f = effectiveFilters(saved, unread);
  // el texto vive acá para que escribir no espere a la base; cada cambio igual se guarda (la lista filtra en vivo)
  const [q, setQ] = useState(saved.q);
  const type = (v: string) => {
    setQ(v);
    saveFilters({ q: v });
  };

  // la carpeta elegida aparece aunque no haya libros ahí (para poder sacarla)
  const shownFolders = f.folder && !folders.includes(f.folder) ? [...folders, f.folder] : folders;
  const folderOptions: ChipOption<string>[] = [
    { value: ALL, label: t('kindle.filters.all') },
    ...shownFolders.map((x) => ({ value: x, label: folderLabel(x, roots) || prettyFolder(`/mnt/us/${x}`) })),
  ];
  const sortOptions: ChipOption<SortKey>[] = (unread ? UNREAD_SORT_KEYS : SORT_KEYS).map((k) => ({
    value: k,
    // en "sin leer" el orden de siempre es por carpeta
    label: unread && k === 'recent' ? t('kindle.filters.byFolder') : SORT_LABEL[k](),
  }));

  return (
    <SheetBody scroll title={t('kindle.filters.title')}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingLeft: 12,
          borderRadius: radius.field,
          borderWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.paper,
          minHeight: 46,
        }}
      >
        <Icon name="search" size={18} color={colors.inkSoft} />
        <Field
          bare
          value={q}
          onChangeText={type}
          placeholder={t('kindle.filters.search')}
          accessibilityLabel={t('kindle.filters.searchA11y')}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={close}
          style={{ flex: 1, paddingVertical: 10 }}
        />
        {!!q && (
          <Press
            onPress={() => type('')}
            accessibilityRole="button"
            accessibilityLabel={t('kindle.filters.clearShort')}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name="close" size={16} color={colors.inkSoft} />
          </Press>
        )}
      </View>

      {shownFolders.length > 0 && (
        <View style={{ gap: 8 }}>
          <Label>{t('kindle.filters.folder')}</Label>
          <ChipRow
            small
            options={folderOptions}
            value={f.folder ?? ALL}
            onChange={(v) => {
              saveFilters({ folder: v === ALL ? null : v });
              // KIN-10: la categoría se recorre en la pantalla (modo carpeta)
              if (v !== ALL) close();
            }}
          />
        </View>
      )}

      <View style={{ gap: 8 }}>
        <Label>{t('kindle.filters.sort')}</Label>
        <ChipRow small options={sortOptions} value={f.sort} onChange={(v) => saveFilters({ sort: v })} />
      </View>

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
        <Button
          label={t('kindle.filters.clear')}
          tone="soft"
          disabled={!filtersActive(f)}
          onPress={() => {
            setQ('');
            clearFilters();
          }}
          style={{ flex: 1 }}
        />
        <Button label={t('kindle.filters.done')} icon="check" onPress={close} style={{ flex: 1 }} />
      </View>
    </SheetBody>
  );
}

export const openFilterSheet = (unread: boolean, folders: string[]) => openSheet(() => <FilterBody unread={unread} folders={folders} />);
