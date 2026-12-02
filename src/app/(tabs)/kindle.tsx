import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, FlatList, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Button, Fab, IconButton } from '@/components/Button';
import { ChipRow, type ChipOption } from '@/components/Chip';
import { FastScroll, useFastScroll } from '@/components/FastScroll';
import { Icon } from '@/components/Icon';
import { EmptyState, ScreenBg, ScreenHeader } from '@/components/Layout';
import { Press } from '@/components/Press';
import { notify } from '@/components/sheets/dialogs';
import { useSheetStore } from '@/components/sheets/store';
import { Body, Muted } from '@/components/Text';
import { first, getKv, setKv, useQuery } from '@/db';
import { books, fileNames, kindleFiles, outbox, type Book, type FileName } from '@/db/kindle';
import { openBookSheet, openUnreadSheet, readTime, shownFile, STATUS_OPTIONS } from '@/features/kindle/BookSheet';
import { toast } from '@/components/UndoToast';
import { useConnection, useRoots } from '@/features/kindle/connection';
import { kindleMessage } from '@/features/kindle/device';
import { openKindleSettings } from '@/features/kindle/KindleSettingsSheet';
import type { BookStatus } from '@/features/kindle/koreader';
import { openOutbox } from '@/features/kindle/OutboxSheet';
import { openMoveSheet } from '@/features/kindle/MoveSheet';
import {
  applyFilters,
  categoriesOf,
  crumbsOf,
  entryOfBook,
  entryOfFile,
  filtersActive,
  folderLabel,
  folderUp,
  folderView,
  inFolder,
  initialOf,
  type FilterEntry,
  type FolderNode,
  type SortKey,
} from '@/features/kindle/filters';
import { clearFilters, effectiveFilters, openFilterSheet, saveFilters, useFilters } from '@/features/kindle/FilterSheet';
import { KINDLE_AUTO, syncKindle } from '@/features/kindle/sync';
import { shownBook } from '@/features/kindle/names';
import { prettyFolder, type KindleFile } from '@/features/kindle/scan';
import { fmt, useToday, weekStartKey } from '@/lib/dates';
import { seeded } from '@/lib/random';
import { colors, fonts, TAB_BAR_SPACE } from '@/theme/tokens';
import { useTabTop } from '@/lib/useTabTop';
import { useSwipeChips } from '@/features/nav/swipe';
import { Pet } from '@/features/pet/Pet';
import { t } from '@/i18n';

const COVERS = ['#D5E4ED', '#F2CBD3', '#D3E0CC', '#DDD3EA', '#F3E2C7'];

function Cover({ book }: { book: { id: string; title: string } }) {
  const bg = COVERS[Math.floor(seeded(book.id)() * COVERS.length)];
  return (
    <View style={{ width: 58, height: 84, borderRadius: 6, backgroundColor: bg, padding: 6, justifyContent: 'flex-end' }}>
      <Text style={{ fontFamily: fonts.title, fontSize: 9, lineHeight: 11, color: colors.ink }} numberOfLines={4}>
        {book.title}
      </Text>
    </View>
  );
}

/** Lo que hace una fila de libro: tocar abre su ficha; en modo carpeta, mantener apretado la elige (KIN-10) */
interface RowActions {
  onPress: () => void;
  onLongPress?: () => void;
  selected?: boolean;
}

/** El tilde de un libro elegido, sobre la tapa */
function Check() {
  return (
    <View
      style={{
        position: 'absolute',
        top: 6,
        left: 6,
        width: 26,
        height: 26,
        borderRadius: 13,
        backgroundColor: colors.moss,
        borderWidth: 2,
        borderColor: colors.card,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name="check" size={14} color={colors.card} stroke={2.6} />
    </View>
  );
}

const rowStyle = (selected?: boolean) => ({
  flexDirection: 'row' as const,
  gap: 12,
  padding: 12,
  borderRadius: 16,
  borderWidth: selected ? 2 : 1,
  borderColor: selected ? colors.moss : colors.line,
  backgroundColor: selected ? colors.sageWash : colors.card,
  // el borde más grueso no corre el contenido
  margin: selected ? -1 : 0,
});

function BookRow({ book, weekSec, act }: { book: Book; weekSec: number; act: RowActions }) {
  const shown = shownBook(book);
  return (
    <Press
      onPress={act.onPress}
      onLongPress={act.onLongPress}
      accessibilityRole="button"
      accessibilityState={act.selected != null ? { selected: act.selected } : undefined}
      accessibilityLabel={act.selected ? t('kindle.folderMode.checkA11y', { title: shown.title }) : `${shown.title}, ${Math.round(book.progress * 100)}%`}
      style={rowStyle(act.selected)}
    >
      <View>
        <Cover book={{ id: book.id, title: shown.title }} />
        {act.selected && <Check />}
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Body style={{ fontFamily: fonts.title, fontSize: 16 }} numberOfLines={2}>
          {shown.title}
        </Body>
        {!!shown.author && <Muted numberOfLines={1}>{shown.author}</Muted>}
        <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.paperDeep, marginTop: 4 }}>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.moss, width: `${Math.round(book.progress * 100)}%` }} />
        </View>
        <Muted style={{ fontSize: 12 }}>
          {Math.round(book.progress * 100)}%{weekSec > 0 ? ` · ${t('kindle.screen.weekRead', { time: readTime(weekSec) })}` : ''}
          {book.review_rating ? ` · ${'★'.repeat(book.review_rating)}` : ''}
        </Muted>
      </View>
    </Press>
  );
}

function UnreadRow({ file, edited, act, showFolder }: { file: KindleFile; edited: FileName | null; act: RowActions; showFolder: boolean }) {
  const { title, author } = shownFile(file.path, file.name, edited);
  return (
    <Press
      onPress={act.onPress}
      onLongPress={act.onLongPress}
      accessibilityRole="button"
      accessibilityState={act.selected != null ? { selected: act.selected } : undefined}
      accessibilityLabel={act.selected ? t('kindle.folderMode.checkA11y', { title }) : t('kindle.screen.unreadA11y', { title })}
      style={rowStyle(act.selected)}
    >
      <View>
        <Cover book={{ id: file.path, title }} />
        {act.selected && <Check />}
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Body style={{ fontFamily: fonts.title, fontSize: 16 }} numberOfLines={2}>
          {title}
        </Body>
        {!!author && <Muted numberOfLines={1}>{author}</Muted>}
        {showFolder && <Muted numberOfLines={1}>{prettyFolder(`/mnt/us/${file.folder}`)}</Muted>}
        <Muted style={{ fontSize: 12 }}>{t('kindle.screen.unread')}</Muted>
      </View>
    </Press>
  );
}

function FolderGlyph() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path
        d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2 2.2h7.4A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"
        stroke={colors.mossDeep}
        strokeWidth={1.7}
        strokeLinejoin="round"
        fill={colors.sageWash}
      />
    </Svg>
  );
}

/** KIN-10: una subcarpeta en modo carpeta */
function FolderRow({ node, onPress }: { node: FolderNode; onPress: () => void }) {
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('kindle.folderMode.subfolderA11y', { name: node.name, count: node.count })}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 14,
        minHeight: 56,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.sageLine,
        backgroundColor: colors.card,
      }}
    >
      <FolderGlyph />
      <Body style={{ flex: 1, fontFamily: fonts.title, fontSize: 16 }} numberOfLines={1}>
        {node.name}
      </Body>
      <Muted>{node.count}</Muted>
      <Icon name="forward" size={18} color={colors.inkSoft} />
    </Press>
  );
}

/** KIN-10: flecha atrás + migas ("filosofía › estoicos"), cada tramo tocable */
function Crumbs({ crumbs, onGo, onUp, exiting }: { crumbs: { path: string; label: string }[]; onGo: (path: string) => void; onUp: () => void; exiting: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: -10 }}>
      <IconButton name="back" label={exiting ? t('kindle.folderMode.exitA11y') : t('kindle.folderMode.upA11y')} color={colors.mossDeep} onPress={onUp} />
      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <View key={c.path} style={{ flexDirection: 'row', alignItems: 'center' }}>
              {i > 0 && <Muted style={{ marginHorizontal: 2 }}>›</Muted>}
              <Press
                onPress={() => onGo(c.path)}
                disabled={last}
                accessibilityRole="button"
                accessibilityLabel={t('kindle.folderMode.crumbA11y', { name: c.label })}
                style={{ minHeight: 40, justifyContent: 'center', paddingHorizontal: 4 }}
              >
                <Body style={{ fontFamily: last ? fonts.title : fonts.bodySemi, fontSize: last ? 18 : 15, color: last ? colors.ink : colors.moss }} numberOfLines={1}>
                  {c.label}
                </Body>
              </Press>
            </View>
          );
        })}
      </View>
    </View>
  );
}

type Shelf = BookStatus | 'unread';
const SHELVES: ChipOption<Shelf>[] = [...STATUS_OPTIONS, { value: 'unread', label: t('kindle.screen.unread') }];

/** Una fila de la lista: un libro leído, uno sin leer o (en modo carpeta) una subcarpeta */
type Row = { kind: 'book'; key: string; book: Book } | { kind: 'file'; key: string; file: KindleFile } | { kind: 'folder'; key: string; node: FolderNode };
type Item = Book | KindleFile;
const isFile = (x: Item): x is KindleFile => 'path' in x;
const rowOf = (x: Item): Row => (isFile(x) ? { kind: 'file', key: x.path, file: x } : { kind: 'book', key: x.id, book: x });

/** Al entrar a lecturas se intenta sincronizar solo si pasaron más de 6 h */
const KINDLE_AUTO_MS = 6 * 3600 * 1000;

export default function KindleScreen() {
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<Row>>(null);
  useTabTop(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }));
  const today = useToday();
  const conn = useConnection();
  const roots = useRoots();
  const [status, setStatus] = useState<Shelf>('reading');
  // todo junto: las categorías (KIN-09) y el modo carpeta (KIN-10) miran todas las estanterías
  const allBooks = useQuery(() => books.list());
  const unread = useQuery(() => kindleFiles.unread());
  // KIN-07: título/autor editados de los sin leer, por ruta
  const edited = useQuery(() => Object.fromEntries(fileNames.all().map((f) => [f.path, f])));
  const week = useQuery(() => books.secondsSince(weekStartKey(today)), [today]);
  const pending = useQuery(() => outbox.pending().length);
  const hasBooks = useQuery(() => !!first('SELECT 1 FROM books LIMIT 1'));
  const [syncing, setSyncing] = useState(false);

  // `quiet`: la sincronización sola al entrar (sin avisos; si el Kindle no está prendido, no pasa nada)
  const sync = async (quiet = false) => {
    if (!conn.host) return quiet ? undefined : openKindleSettings();
    setSyncing(true);
    try {
      const r = await syncKindle();
      if (!quiet)
        notify(
          t('kindle.screen.syncedTitle'),
          t('kindle.screen.synced', { added: r.added, updated: r.updated, unread: r.unread }) +
            (r.names ? t('kindle.edit.sent', { count: r.names }) : '') +
            (r.deleted ? t('kindle.remove.synced', { count: r.deleted }) : '') +
            (r.truncated ? t('kindle.screen.syncedTruncated') : ''),
        );
      // KIN-07: lo editado que esperaba al Kindle llegó en la sincronización sola: se avisa igual
      else if (r.names) toast(t('kindle.edit.sentToast', { count: r.names }));
      // KIN-08: lo borrado sin Kindle se borró recién ahora
      else if (r.deleted) toast(t('kindle.remove.syncedToast', { count: r.deleted }));
    } catch (e) {
      if (!quiet) notify(t('kindle.screen.syncFailed'), kindleMessage(e));
    } finally {
      setSyncing(false);
    }
  };

  const syncRef = useRef(sync);
  syncRef.current = sync;
  useFocusEffect(
    useCallback(() => {
      if (Date.now() - Number(getKv(KINDLE_AUTO) ?? 0) > KINDLE_AUTO_MS) {
        // aunque falle, no se reintenta hasta la próxima ventana
        setKv(KINDLE_AUTO, String(Date.now()));
        syncRef.current(true);
      }
    }, []),
  );

  // KIN-09: búsqueda y orden sobre la estantería elegida; KIN-10: una categoría elegida pasa a modo carpeta
  const saved = useFilters();
  const category = saved.folder;
  const folderMode = category != null;
  // deslizar a los costados recorre las estanterías y en los bordes cambia de sección (NAV-07); en modo carpeta, solo sección
  useSwipeChips(SHELVES, status, setStatus, !folderMode);
  const isUnread = !folderMode && status === 'unread';
  const filters = useMemo(() => effectiveFilters(saved, isUnread), [saved, isUnread]);
  // la carpeta en la que estás dentro de la categoría (se vuelve a la categoría al cambiarla)
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => setAt(null), [category]);
  const here = category != null && at != null && inFolder(at, category) ? at : category;
  // KIN-10: libros elegidos con long-press (por id o ruta)
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const selecting = picked.size > 0;
  useEffect(() => setPicked(new Set()), [here, folderMode]);

  const entry = useCallback((x: Item): FilterEntry => (isFile(x) ? entryOfFile(x, edited[x.path]) : entryOfBook(x)), [edited]);
  const { rows, shelfCount, categories, entries } = useMemo(() => {
    const everything: Item[] = [...allBooks, ...unread];
    const categories = categoriesOf(everything.map((x) => entry(x).folder), roots);
    let rows: Row[];
    let shelfCount: number;
    if (here != null) {
      // modo carpeta: todas las estanterías, subcarpetas arriba y los libros de ahí mismo abajo
      const kept = applyFilters(everything, entry, { ...filters, folder: here });
      const view = folderView(kept, (x) => entry(x).folder, here);
      rows = [...view.subfolders.map((node): Row => ({ kind: 'folder', key: `dir:${node.path}`, node })), ...view.direct.map(rowOf)];
      shelfCount = everything.filter((x) => inFolder(entry(x).folder, here)).length;
    } else {
      const shelf: Item[] = isUnread ? unread : allBooks.filter((b) => b.status === status);
      rows = applyFilters(shelf, entry, filters).map(rowOf);
      shelfCount = shelf.length;
    }
    const entries = new Map(rows.flatMap((r) => (r.kind === 'book' ? [[r.key, entry(r.book)] as const] : r.kind === 'file' ? [[r.key, entry(r.file)] as const] : [])));
    return { rows, shelfCount, categories, entries };
  }, [allBooks, unread, entry, roots, here, filters, isUnread, status]);

  // en modo carpeta la categoría ya se ve en las migas: "filtrado" es solo por búsqueda u orden
  const active = filtersActive(folderMode ? { ...filters, folder: null } : filters);
  const openFilters = () => openFilterSheet(isUnread, categories);

  const up = useCallback(() => {
    if (category == null || here == null) return;
    const next = folderUp(category, here);
    if (next == null) saveFilters({ folder: null });
    else setAt(next);
  }, [category, here]);

  // atrás de Android (NAV-03): primero la sheet de arriba (SheetHost), después la selección, después subir de carpeta
  const backRef = useRef<() => boolean>(() => false);
  backRef.current = () => {
    if (useSheetStore.getState().stack.some((e) => !e.closing)) return false;
    if (selecting) {
      setPicked(new Set());
      return true;
    }
    if (folderMode) {
      up();
      return true;
    }
    return false;
  };
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => backRef.current());
      return () => sub.remove();
    }, []),
  );

  const toggle = (key: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  const actOf = (key: string, open: () => void): RowActions =>
    folderMode
      ? { onPress: selecting ? () => toggle(key) : open, onLongPress: () => toggle(key), selected: selecting ? picked.has(key) : undefined }
      : { onPress: open };

  const moveSelected = () => {
    const items = rows.flatMap((r) =>
      !picked.has(r.key) ? [] : r.kind === 'book' && r.book.file_path ? [{ path: r.book.file_path, bookId: r.book.id }] : r.kind === 'file' ? [{ path: r.file.path }] : [],
    );
    if (!items.length) return;
    openMoveSheet(items);
    setPicked(new Set());
  };

  // KIN-11: scroll rápido; la burbuja dice lo que corresponde al orden elegido
  const fast = useFastScroll();
  const labelAt = (p: number) => {
    if (!rows.length) return '';
    const r = rows[Math.min(rows.length - 1, Math.floor(p * rows.length))];
    if (r.kind === 'folder') return initialOf(r.node.name);
    const e = entries.get(r.key);
    if (!e) return '';
    return bubbleLabel(e, filters.sort, isUnread, roots);
  };

  // los primeros entran con la animación; los que aparecen al scrollear, directo (si no, esperaban su turno)
  const enter = (i: number) => (i < 12 ? FadeInDown.delay(i * 30).duration(220) : undefined);
  const crumbs = category != null && here != null ? crumbsOf(category, here, roots) : [];

  return (
    <ScreenBg>
      {/* lista virtualizada (GEN-06): con muchos libros o archivos solo se dibuja lo que está cerca de la pantalla */}
      <Animated.FlatList
        ref={listRef}
        data={rows}
        keyExtractor={(r) => r.key}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + TAB_BAR_SPACE + 30, gap: 14 }}
        initialNumToRender={10}
        windowSize={7}
        onScroll={fast.onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        ListHeaderComponentStyle={{ gap: 14 }}
        ListHeaderComponent={
          <>
            <ScreenHeader
              title={t('kindle.screen.title')}
              pet={<Pet scene="lecturas" />}
              right={
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  {syncing ? (
                    <ActivityIndicator color={colors.moss} style={{ width: 44, height: 44 }} accessibilityLabel={t('kindle.screen.syncingA11y')} />
                  ) : (
                    <IconButton name="sync" label={t('kindle.screen.syncA11y')} color={colors.inkSoft} onPress={() => sync()} />
                  )}
                  <IconButton name="gear" label={t('kindle.screen.settingsA11y')} color={colors.inkSoft} onPress={openKindleSettings} />
                </View>
              }
            />

            <Press
              onPress={openOutbox}
              accessibilityRole="button"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                padding: 12,
                borderRadius: 16,
                backgroundColor: colors.sageWash,
                borderWidth: 1,
                borderColor: colors.sageLine,
              }}
            >
              <Icon name="book" color={colors.mossDeep} />
              <Body style={{ flex: 1, color: colors.mossDeep }}>
                {pending ? t('kindle.screen.pendingFiles', { count: pending }) : t('kindle.screen.sendBooks')}
              </Body>
              <Icon name="forward" size={18} color={colors.mossDeep} />
            </Press>

            {folderMode ? (
              <Crumbs crumbs={crumbs} onGo={setAt} onUp={up} exiting={here === category} />
            ) : (
              <ChipRow scroll options={SHELVES} value={status} onChange={setStatus} />
            )}

            {active && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -4 }}>
                <Press onPress={openFilters} accessibilityRole="button" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 }}>
                  <Icon name="sliders" size={16} color={colors.mossDeep} />
                  <Muted numberOfLines={1} style={{ flexShrink: 1, color: colors.mossDeep }}>
                    {t('kindle.filters.filtered', { count: rows.filter((r) => r.kind !== 'folder').length })}
                    {filters.q.trim() ? ` · «${filters.q.trim()}»` : ''}
                  </Muted>
                </Press>
                <Press onPress={clearFilters} accessibilityRole="button" style={{ minHeight: 36, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' }}>
                  <Body style={{ color: colors.moss, fontFamily: fonts.bodySemi, fontSize: 14 }}>{t('kindle.filters.clearShort')}</Body>
                </Press>
              </View>
            )}
          </>
        }
        ListEmptyComponent={
          active && shelfCount > 0 ? (
            <EmptyState title={t('kindle.filters.noMatch')} hint={t('kindle.filters.noMatchHint')} />
          ) : folderMode ? (
            <EmptyState title={t('kindle.folderMode.empty')} />
          ) : status === 'unread' ? (
            <EmptyState title={t('kindle.screen.noUnread')} hint={!kindleFiles.get().at ? t('kindle.screen.noUnreadHint') : undefined} />
          ) : (
            <EmptyState
              title={status === 'reading' ? t('kindle.screen.emptyReading') : status === 'complete' ? t('kindle.screen.emptyComplete') : t('kindle.screen.emptyAbandoned')}
              hint={!hasBooks ? t('kindle.screen.emptyHint') : undefined}
            />
          )
        }
        renderItem={({ item, index }) => (
          <Animated.View entering={enter(index)}>
            {item.kind === 'folder' ? (
              <FolderRow node={item.node} onPress={() => setAt(item.node.path)} />
            ) : item.kind === 'file' ? (
              <UnreadRow
                file={item.file}
                edited={edited[item.file.path] ?? null}
                showFolder={!folderMode}
                act={actOf(item.key, () => openUnreadSheet(item.file.path))}
              />
            ) : (
              <BookRow book={item.book} weekSec={week[item.book.id] ?? 0} act={actOf(item.key, () => openBookSheet(item.book.id))} />
            )}
          </Animated.View>
        )}
      />
      <FastScroll
        state={fast}
        onSeek={(offset) => listRef.current?.scrollToOffset({ offset, animated: false })}
        labelAt={labelAt}
        top={insets.top + 8}
        bottom={insets.bottom + TAB_BAR_SPACE + 64}
        accessibilityLabel={t('kindle.fastScroll.a11y')}
      />
      {selecting ? (
        <SelectionBar count={picked.size} onMove={moveSelected} onCancel={() => setPicked(new Set())} bottom={insets.bottom + TAB_BAR_SPACE - 6} />
      ) : (
        // KIN-09: el embudo siempre a mano
        <Fab icon="filter" label={active || folderMode ? t('kindle.filters.fabA11yActive') : t('kindle.filters.fabA11y')} onPress={openFilters} dot={active || folderMode} />
      )}
    </ScreenBg>
  );
}

/** KIN-10: la barra de la multi-selección, donde va el embudo */
function SelectionBar({ count, onMove, onCancel, bottom }: { count: number; onMove: () => void; onCancel: () => void; bottom: number }) {
  return (
    <Animated.View
      entering={FadeInDown.duration(180)}
      style={{
        position: 'absolute',
        left: 16,
        right: 16,
        bottom,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        padding: 8,
        paddingLeft: 16,
        borderRadius: 20,
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.sageLine,
        elevation: 6,
        shadowColor: colors.shadow,
        shadowOpacity: 0.18,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
      }}
    >
      <Body style={{ flex: 1, fontFamily: fonts.bodySemi }} numberOfLines={1}>
        {t('kindle.folderMode.selected', { count })}
      </Body>
      <Button label={t('kindle.folderMode.cancel')} tone="soft" onPress={onCancel} />
      <Button label={t('kindle.folderMode.move')} icon="forward" onPress={onMove} />
    </Animated.View>
  );
}

/** KIN-11: lo que dice la burbuja según el orden: la inicial del título o del autor, la fecha, las estrellas, el progreso o la carpeta */
function bubbleLabel(e: FilterEntry, sort: SortKey, unread: boolean, roots: string[]): string {
  switch (sort) {
    case 'author':
      return initialOf(e.author);
    case 'recent':
      if (unread) return e.folder ? folderLabel(e.folder, roots) : '';
      return e.lastOpen ? fmt(new Date(e.lastOpen * 1000), t('kindle.fastScroll.month')) : t('kindle.fastScroll.never');
    case 'rating':
      return e.rating ? '★'.repeat(e.rating) : '–';
    case 'progress':
      return e.progress != null ? `${Math.round(e.progress * 100)}%` : '–';
    default:
      return initialOf(e.title);
  }
}
