import { useState } from 'react';
import { shownBook } from './names';
import { saveBookName, saveFileName, type NameOutcome } from './edits';
import { syncKindle } from './sync';
import { canReachKindle, removeBook, removeUnread, type RemoveOutcome } from './remove';
import { openMoveSheet } from './MoveSheet';
import { toast } from '@/components/UndoToast';
import { Text, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { ChipOption, ChipRow } from '@/components/Chip';
import { Field } from '@/components/Field';
import { Press } from '@/components/Press';
import { confirm } from '@/components/sheets/dialogs';
import { useDirty, useDismissGuard } from '@/components/sheets/guard';
import { SheetBody } from '@/components/sheets/SheetBody';
import { EditButton, editGuard, useEditMode } from '@/components/sheets/edit';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Body, Label, Muted } from '@/components/Text';
import { useQuery } from '@/db';
import { books, fileNames, highlights, kindleFiles, type BookHighlight, type FileName } from '@/db/kindle';
import { t } from '@/i18n';
import { fmt } from '@/lib/dates';
import { colors, fonts } from '@/theme/tokens';
import type { BookStatus } from './koreader';
import { prettyFolder, titleFromFile } from './scan';

export const STATUS_OPTIONS: ChipOption<BookStatus>[] = [
  { value: 'reading', label: t('kindle.status.reading') },
  { value: 'complete', label: t('kindle.status.complete'), color: colors.blushDeep, ink: colors.roseInk },
  { value: 'abandoned', label: t('kindle.status.abandoned'), color: colors.paperDeep, ink: colors.inkSoft },
];

export const readTime = (sec: number) => {
  const m = Math.round(sec / 60);
  if (m < 60) return t('kindle.readTime.min', { m });
  const h = Math.floor(m / 60);
  return m % 60 ? t('kindle.readTime.hoursMin', { h, m: m % 60 }) : t('kindle.readTime.hours', { h });
};

function Stars({ value, onChange }: { value: number | null; onChange?: (v: number | null) => void }) {
  // KIN-03: en solo lectura, las estrellas son un dibujo (no se tocan)
  if (!onChange)
    return (
      <Text accessibilityLabel={t('kindle.book.stars', { count: value ?? 0 })} style={{ fontSize: 22, letterSpacing: 2 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Text key={n} style={{ color: (value ?? 0) >= n ? colors.clay : colors.line }}>
            ★
          </Text>
        ))}
      </Text>
    );
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = (value ?? 0) >= n;
        return (
          <Press
            key={n}
            onPress={() => onChange(value === n ? null : n)}
            accessibilityRole="button"
            accessibilityLabel={t('kindle.book.stars', { count: n })}
            accessibilityState={{ selected: on }}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontSize: 28, color: on ? colors.clay : colors.line }}>★</Text>
          </Press>
        );
      })}
    </View>
  );
}

const HIGHLIGHTS_SHOWN = 5;

/** "cap. 3 · pág. 45 · 12 oct" */
const highlightMeta = (h: BookHighlight) =>
  [
    // "Capítulo 3" ya dice que es un capítulo: solo "3" o "La partida" llevan "cap."
    h.chapter && (/^(cap|chap|ch\.)/i.test(h.chapter) ? h.chapter : t('kindle.highlights.chapter', { chapter: h.chapter })),
    h.page != null && t('kindle.highlights.page', { page: h.page }),
    h.created_at && /^\d{4}-\d{2}-\d{2}/.test(h.created_at) && fmt(h.created_at.slice(0, 10), t('kindle.highlights.date')),
  ]
    .filter(Boolean)
    .join(' · ');

/** KIN-05: los subrayados de KOReader, debajo de la reseña (no aparece si no hay) */
function Highlights({ bookId }: { bookId: string }) {
  const list = useQuery(() => highlights.list(bookId), [bookId]);
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, HIGHLIGHTS_SHOWN);
  return (
    <View style={{ gap: 14, marginTop: 8 }}>
      <Label>{t('kindle.highlights.title', { count: list.length })}</Label>
      {shown.map((h) => {
        const meta = highlightMeta(h);
        return (
          <View key={h.id} style={{ borderLeftWidth: 3, borderLeftColor: colors.rose, paddingLeft: 12, gap: 4 }}>
            <Body style={{ lineHeight: 22 }}>{h.text}</Body>
            {!!h.note && <Body style={{ color: colors.moss, fontFamily: fonts.bodySemi, fontSize: 14 }}>{h.note}</Body>}
            {!!meta && (
              <Muted numberOfLines={1} style={{ fontSize: 12, color: colors.inkFaint }}>
                {meta}
              </Muted>
            )}
          </View>
        );
      })}
      {!all && list.length > HIGHLIGHTS_SHOWN && (
        <Press onPress={() => setAll(true)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Body style={{ color: colors.moss, fontFamily: fonts.bodySemi }}>{t('kindle.highlights.seeAll', { count: list.length })}</Body>
        </Press>
      )}
    </View>
  );
}

/** KIN-07: cómo terminó mandar el título/autor al Kindle, en la pastilla; si llegó, se vuelve a sincronizar */
function announceName(r: NameOutcome) {
  if (r.kind === 'renamed' || r.kind === 'saved') {
    toast(r.kind === 'renamed' ? t('kindle.edit.renamed') : r.clash ? t('kindle.edit.clash') : t('kindle.edit.savedKindle'));
    syncKindle().catch(() => undefined);
  } else toast(r.kind === 'pending' ? t('kindle.edit.pending') : t('kindle.edit.failed'));
}

/** KIN-08: confirmación clara (se va el archivo con su progreso y subrayados; no se deshace) */
const confirmRemove = () =>
  confirm({
    title: t('kindle.remove.title'),
    message: canReachKindle() ? t('kindle.remove.message') : t('kindle.remove.messageOffline'),
    confirmLabel: t('kindle.remove.confirm'),
    destructive: true,
  });

const announceRemove = (r: RemoveOutcome) => toast(t(`kindle.remove.${r.kind}`));

/** KIN-12: "mover a otra carpeta" (cierra la ficha: el libro cambia de ruta) */
const MoveButton = ({ onPress }: { onPress: () => void }) => <Button label={t('kindleOrg.move.button')} icon="forward" tone="soft" onPress={onPress} />;

const moveFrom = (close: () => void, item: { path: string; bookId?: string }) => {
  close();
  openMoveSheet([item]);
};

/** Título y autor editables (KIN-07): arriba de todo, solo en modo "editar" */
function NameFields(p: { title: string; author: string; onTitle: (v: string) => void; onAuthor: (v: string) => void }) {
  return (
    <View style={{ gap: 10 }}>
      <Field label={t('kindle.edit.title')} value={p.title} onChangeText={p.onTitle} />
      <Field label={t('kindle.edit.author')} value={p.author} onChangeText={p.onAuthor} placeholder={t('kindle.edit.authorPlaceholder')} />
      <Muted style={{ fontSize: 12 }}>{t('kindle.edit.hint')}</Muted>
    </View>
  );
}

/** Lo escrito, si cambió respecto de lo que se muestra (sin título no se cambia nada) */
const nameChange = (title: string, author: string, shown: { title: string; author: string | null }) => {
  const ttl = title.trim();
  const who = author.trim() || null;
  return ttl && (ttl !== shown.title || who !== shown.author) ? { title: ttl, author: who } : null;
};

function BookDetail({ id }: { id: string }) {
  const { close } = useSheet();
  const book = useQuery(() => books.get(id), [id]);
  const initial = book ? shownBook(book) : { title: '', author: null };
  const [text, setText] = useState(book?.review_text ?? '');
  const [rating, setRating] = useState<number | null>(book?.review_rating ?? null);
  const [title, setTitle] = useState(initial.title);
  const [author, setAuthor] = useState(initial.author ?? '');
  // KIN-03: con reseña abre en solo lectura (DIS-13); sin reseña, directo a escribirla
  const { editing, readOnly, startEditing, focusRef } = useEditMode(!!(book?.review_text || book?.review_rating != null));
  const change = nameChange(title, author, initial);
  const save = () => {
    books.setReview(id, text.trim() || null, rating);
    close();
    if (change) saveBookName(id, change.title, change.author).then(announceName);
  };
  // DIS-10: cerrar deslizando, tocando afuera o con atrás guarda la reseña y el nombre escritos
  const dirty = useDirty({ text, rating, title, author });
  useDismissGuard(editGuard(editing, { dirty, save: book ? save : null, saved: change ? t('kindle.edit.saved') : t('kindle.book.reviewSaved') }));
  if (!book) return null;

  // KIN-08: borra en rem y en el Kindle (archivo + .sdr); sin Kindle, queda pendiente
  const remove = async () => {
    if (await confirmRemove()) {
      close();
      announceRemove(await removeBook(id));
    }
  };

  const shown = shownBook(book);
  return (
    <SheetBody scroll title={shown.title} right={<IconButton name="trash" label={t('kindle.remove.a11y')} color={colors.clay} onPress={remove} />}>
      {!!shown.author && <Muted style={{ fontSize: 15, marginTop: -8 }}>{shown.author}</Muted>}
      {editing && <NameFields title={title} author={author} onTitle={setTitle} onAuthor={setAuthor} />}
      <View style={{ gap: 6 }}>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.paperDeep }}>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.moss, width: `${Math.round(book.progress * 100)}%` }} />
        </View>
        <Muted>
          {Math.round(book.progress * 100)}% · {t('kindle.book.read', { time: readTime(book.total_read_sec) })}
          {book.last_open ? t('kindle.book.lastOpen', { date: fmt(new Date(book.last_open * 1000), t('kindle.book.lastOpenDate')) }) : ''}
        </Muted>
      </View>

      <View style={{ gap: 8 }}>
        <Label>{t('kindle.book.status')}</Label>
        <ChipRow options={STATUS_OPTIONS} value={book.status} onChange={(s) => books.setStatus(id, s)} />
      </View>

      <View style={{ gap: 8 }}>
        <Label>{t('kindle.book.yourReview')}</Label>
        {readOnly ? (
          <>
            {book.review_rating != null && <Stars value={book.review_rating} />}
            {!!book.review_text && <Body style={{ lineHeight: 22 }}>{book.review_text}</Body>}
          </>
        ) : (
          <>
            <Stars value={rating} onChange={setRating} />
            <Field ref={focusRef} value={text} onChangeText={setText} placeholder={t('kindle.book.reviewPlaceholder')} multiline style={{ minHeight: 120, fontSize: 15 }} />
          </>
        )}
        {book.review_at && <Muted style={{ fontSize: 12 }}>{t('kindle.book.reviewSavedAt', { date: fmt(new Date(book.review_at), t('kindle.book.reviewSavedDate')) })}</Muted>}
      </View>
      {readOnly ? (
        <EditButton onPress={startEditing} />
      ) : (
        <>
          <Button label={change ? t('kindle.book.save') : t('kindle.book.saveReview')} icon="check" onPress={save} />
          <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.inkFaint }}>{t('kindle.book.reviewLocal')}</Text>
        </>
      )}
      {/* KIN-12: mover a otra carpeta del Kindle (si se sabe dónde está); también sin reseña, que abre editando */}
      {!!book.file_path && <MoveButton onPress={() => moveFrom(close, { path: book.file_path!, bookId: id })} />}

      <Highlights bookId={id} />
    </SheetBody>
  );
}

export const openBookSheet = (id: string) => openSheet(() => <BookDetail id={id} />);

const fileSize = (n: number | null) => (n == null ? null : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Ficha simple de un libro del Kindle que nunca se abrió (KIN-02) */
function UnreadDetail({ path }: { path: string }) {
  const { close } = useSheet();
  const file = useQuery(() => kindleFiles.find(path), [path]);
  const edited = useQuery(() => fileNames.get(path), [path]);
  const initial = shownFile(path, file?.name ?? '', edited);
  const [title, setTitle] = useState(initial.title);
  const [author, setAuthor] = useState(initial.author ?? '');
  // KIN-07: ficha en solo lectura; "editar" muestra título y autor (DIS-13)
  const { editing, readOnly, startEditing } = useEditMode(true);
  const change = nameChange(title, author, initial);
  const save = () => {
    close();
    if (change) saveFileName(path, change.title, change.author).then(announceName);
  };
  const dirty = useDirty({ title, author });
  // sin título no se puede guardar: pregunta antes de descartar (DIS-10)
  useDismissGuard(editGuard(editing, { dirty, save: title.trim() ? save : null, saved: t('kindle.edit.saved') }));
  if (!file) return null;
  const size = fileSize(file.size);
  const remove = async () => {
    if (await confirmRemove()) {
      close();
      announceRemove(await removeUnread(path));
    }
  };
  return (
    <SheetBody scroll title={initial.title} right={<IconButton name="trash" label={t('kindle.remove.a11y')} color={colors.clay} onPress={remove} />}>
      {!!initial.author && <Muted style={{ fontSize: 15, marginTop: -8 }}>{initial.author}</Muted>}
      {editing && <NameFields title={title} author={author} onTitle={setTitle} onAuthor={setAuthor} />}
      <View style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: colors.paperDeep }}>
        <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.inkSoft }}>{t('kindle.unread.badge')}</Text>
      </View>
      <View style={{ gap: 4 }}>
        <Label>{t('kindle.unread.folder')}</Label>
        <Muted style={{ fontSize: 15 }}>{prettyFolder(`/mnt/us/${file.folder}`)}</Muted>
      </View>
      <View style={{ gap: 4 }}>
        <Label>{t('kindle.unread.file')}</Label>
        <Muted style={{ fontSize: 15 }}>
          {file.name}
          {size ? ` · ${size}` : ''}
        </Muted>
      </View>
      <Muted style={{ fontSize: 12 }}>{t('kindle.unread.hint')}</Muted>
      {readOnly ? (
        <>
          <EditButton onPress={startEditing} />
          <MoveButton onPress={() => moveFrom(close, { path })} />
        </>
      ) : (
        <Button label={t('kindle.book.save')} icon="check" onPress={save} disabled={!title.trim()} />
      )}
    </SheetBody>
  );
}

/** Título y autor de un sin leer: los editados tal cual (KIN-07) o los del nombre del archivo */
export const shownFile = (path: string, name: string, edited: FileName | null) =>
  edited && edited.path === path ? { title: edited.title, author: edited.author } : { title: titleFromFile(name), author: null as string | null };

export const openUnreadSheet = (path: string) => openSheet(() => <UnreadDetail path={path} />);
