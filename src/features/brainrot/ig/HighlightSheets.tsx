import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, useWindowDimensions, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { Press, ScrollPress } from '@/components/Press';
import { confirm, notify } from '@/components/sheets/dialogs';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import type { IgApi } from './IgBridge';
import type { IgStoryItem } from './parse';
import { archiveHasMore, createHighlight, deleteHighlight, editHighlight, loadArchive, loadHighlightReel, loadProfile, useIgProfile, type IgHighlight } from './profile';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Círculo de una destacada (portada y nombre), como en el perfil de Instagram.
 *  Siempre vive en una fila deslizable: usa `ScrollPress` (DIS-11) para que el toque no se corra al scrollear. */
export function HighlightCircle({
  cover,
  title,
  onPress,
  onLongPress,
  selected,
  icon,
}: {
  cover?: string | null;
  title: string;
  onPress: () => void;
  onLongPress?: () => void;
  selected?: boolean;
  icon?: 'plus';
}) {
  return (
    <ScrollPress
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={icon ? title : t('ig.highlights.a11y', { title })}
      accessibilityHint={onLongPress ? t('ig.holdToEdit') : undefined}
      style={{ alignItems: 'center', width: 72, gap: 4 }}
    >
      <View style={{ padding: 2.5, borderRadius: 36, borderWidth: 1.5, borderColor: selected ? colors.rose : colors.line }}>
        {icon ? (
          <View style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paperDeep }}>
            <Icon name="plus" size={24} color={colors.inkSoft} />
          </View>
        ) : cover ? (
          <Image source={{ uri: cover }} style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: colors.paperDeep }} />
        ) : (
          <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: colors.blush }} />
        )}
      </View>
      <Text numberOfLines={1} style={{ fontFamily: fonts.bodySemi, fontSize: 11, color: colors.inkSoft }}>
        {title}
      </Text>
    </ScrollPress>
  );
}

/** Miniatura 9:16 de una story (foto o tapa del video) */
function Thumb({ item, w, onPress, ring, badge, label }: { item: IgStoryItem; w: number; onPress: () => void; ring?: boolean; badge?: 'check' | 'close' | null; label: string }) {
  return (
    <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!ring }}>
      <View style={{ width: w, height: (w * 16) / 9, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.paperDeep, borderWidth: ring ? 3 : 0, borderColor: colors.rose }}>
        {!!(item.thumb ?? item.image) && <Image source={{ uri: (item.thumb ?? item.image)! }} contentFit="cover" recyclingKey={item.pk} style={{ flex: 1 }} />}
        {badge && (
          <View
            style={{
              position: 'absolute',
              top: 4,
              right: 4,
              width: 22,
              height: 22,
              borderRadius: 11,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: badge === 'check' ? colors.rose : 'rgba(29,26,25,0.6)',
            }}
          >
            <Icon name={badge === 'check' ? 'check' : 'close'} size={13} color={colors.white} stroke={2.4} />
          </View>
        )}
      </View>
    </Press>
  );
}

/** "Destacar": agrega tu story a una destacada que ya tenés o crea una nueva con ella */
function PickSheet({ ig, pks }: { ig: IgApi; pks: string[] }) {
  const { close } = useSheet();
  const highlights = useIgProfile((s) => s.highlights);
  const [busy, setBusy] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');

  useEffect(() => {
    if (!useIgProfile.getState().highlights.length) loadProfile(ig).catch(() => {});
  }, [ig]);

  const addTo = async (h: IgHighlight) => {
    if (busy) return;
    setBusy(h.id);
    try {
      await editHighlight(ig, h.id, { title: h.title, add: pks });
      close();
      notify(t('ig.highlights.addedTitle'), t('ig.highlights.addedMsg', { title: h.title }));
    } catch (e) {
      setBusy(null);
      notify(t('ig.highlights.addFailed'), errText(e));
    }
  };
  const create = async () => {
    const n = name.trim();
    if (!n || busy) return;
    setBusy('new');
    try {
      await createHighlight(ig, n, pks);
      close();
      notify(t('ig.highlights.createdTitle'), t('ig.highlights.createdMsg', { title: n }));
    } catch (e) {
      setBusy(null);
      notify(t('ig.highlights.createFailed'), errText(e));
    }
  };

  return (
    <SheetBody title={t('ig.highlight')}>
      <Muted>{t('ig.highlights.pickHint')}</Muted>
      {/* scroll de gesture-handler: el de React Native perdía el gesto contra el arrastre de la sheet (IG-18) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ flexGrow: 0, flexShrink: 0, marginHorizontal: -18 }}
        contentContainerStyle={{ gap: 6, paddingHorizontal: 18 }}
      >
        <HighlightCircle title={t('ig.newShort')} icon="plus" selected={naming} onPress={() => setNaming(true)} />
        {highlights.map((h) => (
          <View key={h.id}>
            <HighlightCircle cover={h.cover} title={h.title} onPress={() => addTo(h)} />
            {busy === h.id && <ActivityIndicator color={colors.rose} style={{ position: 'absolute', top: 22, left: 26 }} />}
          </View>
        ))}
      </ScrollView>
      {naming && (
        <>
          <Field label={t('ig.highlights.nameLabel')} value={name} onChangeText={setName} autoFocus placeholder={t('ig.highlights.namePlaceholder')} onSubmitEditing={create} returnKeyType="done" />
          <Button label={busy === 'new' ? t('ig.creating') : t('ig.create')} onPress={create} disabled={!!busy || !name.trim()} />
        </>
      )}
    </SheetBody>
  );
}

/** Abre "destacar" para estas stories tuyas (pk) */
export const openHighlightPicker = (ig: IgApi, pks: string[], onDismiss?: () => void) => openSheet(() => <PickSheet ig={ig} pks={pks} />, { onDismiss });

/** Tus stories viejas para elegir (grilla de 4 columnas, de a unos días) */
function ArchivePicker({ ig, chosen, hidden, onToggle }: { ig: IgApi; chosen: Set<string>; hidden: Set<string>; onToggle: (it: IgStoryItem) => void }) {
  const { width } = useWindowDimensions();
  const archive = useIgProfile((s) => s.archive);
  const more = useIgProfile(archiveHasMore);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const w = (width - 36 - 18) / 4;

  const load = async (next: boolean) => {
    if (loading) return;
    setLoading(true);
    try {
      await loadArchive(ig, next);
      setError(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (!useIgProfile.getState().archiveDays) load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = archive.filter((a) => !hidden.has(a.pk));
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {shown.map((it) => (
          <Thumb key={it.pk} item={it} w={w} ring={chosen.has(it.pk)} badge={chosen.has(it.pk) ? 'check' : null} onPress={() => onToggle(it)} label={t('ig.highlights.archiveStory')} />
        ))}
      </View>
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
      {loading ? (
        <ActivityIndicator color={colors.rose} />
      ) : more ? (
        <Button label={t('ig.highlights.olderButton')} tone="soft" onPress={() => load(true)} />
      ) : !shown.length ? (
        <Muted style={{ textAlign: 'center' }}>{t('ig.highlights.archiveEmpty')}</Muted>
      ) : null}
    </View>
  );
}

/**
 * Crear o editar una destacada (mantener apretada una en el perfil): nombre, portada, stories que tiene
 * y agregar del archivo; borrarla pide confirmación.
 */
function EditSheet({ ig, highlight }: { ig: IgApi; highlight?: IgHighlight }) {
  const { close } = useSheet();
  const { width } = useWindowDimensions();
  const [mode, setMode] = useState<'edit' | 'archive'>(highlight ? 'edit' : 'archive');
  const [title, setTitle] = useState(highlight?.title ?? '');
  const [items, setItems] = useState<IgStoryItem[] | null>(highlight ? null : []);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState<IgStoryItem[]>([]);
  const [cover, setCover] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const w = (width - 36 - 18) / 4;

  useEffect(() => {
    if (!highlight) return;
    loadHighlightReel(ig, highlight.id)
      .then((r) => setItems(r.items))
      .catch((e) => setError(errText(e)));
  }, [ig, highlight]);

  // lo que va a quedar: las que tenía (menos las que sacaste) y las nuevas
  const result = useMemo(() => [...(items ?? []).filter((i) => !removed.has(i.pk)), ...added], [items, removed, added]);
  const chosen = useMemo(() => new Set(added.map((a) => a.pk)), [added]);
  const inside = useMemo(() => new Set((items ?? []).map((i) => i.pk)), [items]);

  const toggleArchive = (it: IgStoryItem) => {
    if (inside.has(it.pk)) return;
    setAdded((l) => (l.some((a) => a.pk === it.pk) ? l.filter((a) => a.pk !== it.pk) : [...l, it]));
  };
  const toggleRemove = (it: IgStoryItem) => {
    if (added.some((a) => a.pk === it.pk)) return setAdded((l) => l.filter((a) => a.pk !== it.pk));
    setRemoved((s) => {
      const n = new Set(s);
      if (n.has(it.pk)) n.delete(it.pk);
      else n.add(it.pk);
      return n;
    });
    if (cover === it.pk) setCover(undefined);
  };

  const saveIt = async () => {
    const name = title.trim();
    if (busy) return;
    if (!name) return setError(t('ig.highlights.needName'));
    if (!result.length) return setError(highlight ? t('ig.highlights.emptyEdit') : t('ig.highlights.emptyNew'));
    setBusy(true);
    setError(null);
    try {
      if (highlight) await editHighlight(ig, highlight.id, { title: name, coverPk: cover, add: added.map((a) => a.pk), remove: [...removed] });
      else
        await createHighlight(
          ig,
          name,
          result.map((r) => r.pk),
          cover ?? result[0].pk,
        );
      close();
    } catch (e) {
      setBusy(false);
      setError(errText(e));
    }
  };

  const remove = async () => {
    if (!highlight || busy) return;
    const ok = await confirm({
      title: t('ig.deleteNamed', { name: highlight.title }),
      message: t('ig.highlights.deleteMsg'),
      confirmLabel: t('common.delete'),
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteHighlight(ig, highlight.id);
      close();
    } catch (e) {
      setBusy(false);
      notify(t('ig.deleteFailed'), errText(e));
    }
  };

  if (mode === 'archive') {
    return (
      <SheetBody scroll title={highlight ? t('ig.highlights.addFromArchive') : t('ig.highlights.new')}>
        <Muted>{added.length ? t('ig.highlights.chosen', { count: added.length }) : t('ig.highlights.tapToChoose')}</Muted>
        <ArchivePicker ig={ig} chosen={chosen} hidden={inside} onToggle={toggleArchive} />
        <Button label={highlight ? t('common.done') : t('ig.highlights.next')} onPress={() => setMode('edit')} disabled={!highlight && !added.length} />
      </SheetBody>
    );
  }

  return (
    <SheetBody scroll title={highlight ? t('ig.highlights.edit') : t('ig.highlights.new')}>
      <Field label={t('common.name')} value={title} onChangeText={setTitle} placeholder={t('ig.highlights.namePlaceholder')} returnKeyType="done" />
      <Muted>{t('ig.highlights.editHint')}</Muted>
      {items === null ? (
        error ? null : (
          <ActivityIndicator color={colors.rose} />
        )
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {[...(items ?? []), ...added].map((it) => {
            const out = removed.has(it.pk);
            return (
              <View key={it.pk} style={{ opacity: out ? 0.35 : 1 }}>
                <Thumb item={it} w={w} ring={!out && cover === it.pk} onPress={() => !out && setCover(it.pk)} label={cover === it.pk ? t('ig.highlights.coverChosen') : t('ig.highlights.useAsCover')} />
                <Press
                  onPress={() => toggleRemove(it)}
                  accessibilityRole="button"
                  accessibilityLabel={out ? t('ig.highlights.putBack') : t('ig.highlights.takeOut')}
                  hitSlop={8}
                  style={{
                    position: 'absolute',
                    top: 4,
                    right: 4,
                    width: 24,
                    height: 24,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: out ? colors.moss : 'rgba(29,26,25,0.6)',
                  }}
                >
                  <Icon name={out ? 'repeat' : 'close'} size={13} color={colors.white} stroke={2.4} />
                </Press>
              </View>
            );
          })}
        </View>
      )}
      <Button label={t('ig.highlights.addFromArchive')} icon="plus" tone="soft" onPress={() => setMode('archive')} />
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
      <Button label={busy ? t('ig.saving') : highlight ? t('common.save') : t('ig.create')} onPress={saveIt} disabled={busy || items === null} />
      {highlight && <Button label={t('ig.highlights.delete')} tone="soft" icon="trash" onPress={remove} disabled={busy} />}
    </SheetBody>
  );
}

export const openHighlightEditor = (ig: IgApi, highlight?: IgHighlight) => openSheet(() => <EditSheet ig={ig} highlight={highlight} />);
