import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { confirm, notify } from '@/components/sheets/dialogs';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import type { IgApi } from './IgBridge';
import { createCollection, deleteCollection, renameCollection, setInCollection, useCollections } from './media';
import type { IgCollection } from './parse';
import { safePush } from '@/lib/nav';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Nombre de una colección nueva o cambiarle el nombre a una */
function NameSheet({ ig, collection, mediaPk }: { ig: IgApi; collection?: IgCollection; mediaPk?: string }) {
  const { close } = useSheet();
  const [name, setName] = useState(collection?.name ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const n = name.trim();
    if (!n || busy) return;
    setBusy(true);
    try {
      if (collection) await renameCollection(ig, collection.id, n);
      else await createCollection(ig, n, mediaPk ? [mediaPk] : []);
      close();
    } catch (e) {
      setBusy(false);
      notify(collection ? t('ig.collections.renameFailed') : t('ig.collections.createFailed'), errText(e));
    }
  };
  return (
    <SheetBody title={collection ? t('ig.collections.rename') : t('ig.collections.new')}>
      <Field label={t('common.name')} value={name} onChangeText={setName} autoFocus placeholder={t('ig.collections.namePlaceholder')} onSubmitEditing={save} returnKeyType="done" />
      {mediaPk && <Muted>{t('ig.collections.postInside')}</Muted>}
      <Button label={busy ? t('ig.saving') : collection ? t('common.save') : t('ig.create')} onPress={save} disabled={busy || !name.trim()} />
    </SheetBody>
  );
}

export const openNewCollection = (ig: IgApi, mediaPk?: string) => openSheet(() => <NameSheet ig={ig} mediaPk={mediaPk} />);

/** Mantener apretada una colección: cambiarle el nombre o borrarla */
function ActionsSheet({ ig, collection, onDeleted }: { ig: IgApi; collection: IgCollection; onDeleted?: () => void }) {
  const { close } = useSheet();
  const remove = async () => {
    const ok = await confirm({
      title: t('ig.deleteNamed', { name: collection.name }),
      message: t('ig.collections.deleteMsg'),
      confirmLabel: t('common.delete'),
      destructive: true,
    });
    if (!ok) return;
    close();
    try {
      await deleteCollection(ig, collection.id);
      onDeleted?.();
    } catch (e) {
      notify(t('ig.deleteFailed'), errText(e));
    }
  };
  return (
    <SheetBody title={collection.name}>
      <Muted>{t('ig.collections.posts', { count: collection.count })}</Muted>
      <Button
        label={t('ig.collections.rename')}
        tone="soft"
        onPress={() => {
          close();
          openSheet(() => <NameSheet ig={ig} collection={collection} />);
        }}
      />
      <Button label={t('ig.collections.delete')} tone="danger" onPress={remove} />
    </SheetBody>
  );
}

export const openCollectionActions = (ig: IgApi, collection: IgCollection, onDeleted?: () => void) =>
  openSheet(() => <ActionsSheet ig={ig} collection={collection} onDeleted={onDeleted} />);

/** Guardar un post en una colección (o sacarlo de la que lo estás mirando) */
function PickSheet({ ig, pk, from }: { ig: IgApi; pk: string; from?: string }) {
  const { close } = useSheet();
  const list = useCollections((s) => s.list);
  const [busy, setBusy] = useState<string | null>(null);
  const put = async (c: IgCollection, on: boolean) => {
    setBusy(c.id);
    try {
      await setInCollection(ig, c.id, pk, on);
      close();
      notify(on ? t('ig.collections.savedIn', { name: c.name }) : t('ig.collections.removedFrom', { name: c.name }));
    } catch (e) {
      setBusy(null);
      notify(t('ig.failed'), errText(e));
    }
  };
  const current = from ? list.find((c) => c.id === from) : undefined;
  return (
    <SheetBody scroll title={t('ig.collections.saveIn')}>
      {current && <Button label={t('ig.collections.removeFrom', { name: current.name })} tone="soft" onPress={() => put(current, false)} disabled={!!busy} />}
      {list
        .filter((c) => c.id !== from)
        .map((c) => (
          <Press
            key={c.id}
            onPress={() => put(c, true)}
            disabled={!!busy}
            accessibilityRole="button"
            accessibilityLabel={t('ig.collections.saveInA11y', { name: c.name })}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingVertical: 4,
            }}
          >
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 10,
                overflow: 'hidden',
                backgroundColor: colors.paperDeep,
              }}
            >
              {c.cover && <Image source={{ uri: c.cover }} contentFit="cover" style={{ flex: 1 }} />}
            </View>
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                fontFamily: fonts.bodySemi,
                fontSize: 15,
                color: colors.ink,
              }}
            >
              {c.name}
            </Text>
            {busy === c.id && <ActivityIndicator color={colors.rose} />}
          </Press>
        ))}
      <Press
        onPress={() => {
          close();
          openNewCollection(ig, pk);
        }}
        accessibilityRole="button"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 4,
        }}
      >
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 10,
            borderWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: colors.line,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="plus" size={18} color={colors.inkSoft} />
        </View>
        <Text
          style={{
            fontFamily: fonts.bodySemi,
            fontSize: 15,
            color: colors.moss,
          }}
        >
          {t('ig.collections.new')}
        </Text>
      </Press>
    </SheetBody>
  );
}

export const openPickCollection = (ig: IgApi, pk: string, from?: string) => openSheet(() => <PickSheet ig={ig} pk={pk} from={from} />);

/** Fila de colecciones arriba de los guardados: "nueva" y las tuyas; mantener apretada una la edita */
export function CollectionsRow({ ig }: { ig: IgApi }) {
  const list = useCollections((s) => s.list);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{
        gap: 10,
        paddingHorizontal: 10,
        paddingVertical: 10,
      }}
    >
      <Tile label={t('ig.newShort')} onPress={() => openNewCollection(ig)}>
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: colors.line,
            borderRadius: 14,
          }}
        >
          <Icon name="plus" size={22} color={colors.inkSoft} />
        </View>
      </Tile>
      {list.map((c) => (
        <Tile
          key={c.id}
          label={c.name}
          sub={String(c.count)}
          onPress={() =>
            safePush({
              pathname: '/ig-collection',
              params: { id: c.id, name: c.name },
            })
          }
          onLongPress={() => openCollectionActions(ig, c)}
        >
          {c.cover ? <Image source={{ uri: c.cover }} recyclingKey={c.id} contentFit="cover" cachePolicy="memory-disk" style={{ flex: 1 }} /> : null}
        </Tile>
      ))}
    </ScrollView>
  );
}

function Tile({
  label,
  sub,
  children,
  onPress,
  onLongPress,
}: {
  label: string;
  sub?: string;
  children: ReactNode;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  return (
    <Press
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={sub ? t('ig.collections.tileA11y', { name: label, count: sub }) : t('ig.collections.newA11y')}
      accessibilityHint={onLongPress ? t('ig.holdToEdit') : undefined}
      style={{ width: 92, gap: 4 }}
    >
      <View
        style={{
          width: 92,
          height: 92,
          borderRadius: 14,
          overflow: 'hidden',
          backgroundColor: colors.paperDeep,
        }}
      >
        {children}
      </View>
      <Text numberOfLines={1} style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: colors.ink }}>
        {label}
      </Text>
    </Press>
  );
}
