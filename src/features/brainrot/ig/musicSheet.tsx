import { useEventListener } from 'expo';
import { Image } from 'expo-image';
import { useVideoPlayer } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View, type GestureResponderEvent } from 'react-native';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import type { IgApi } from './IgBridge';
import { loadSavedAudios, mmss, musicWindow, storyLength, type SavedAudio } from './music';

/** La música elegida para la story: el audio y desde dónde arranca (dura lo que la story) */
export interface StoryMusic {
  audio: SavedAudio;
  startMs: number;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Barra con todo el tema y el tramo que suena; tocarla mueve el arranque */
function WindowBar({ audioMs, startMs, lenMs, onSeek }: { audioMs: number; startMs: number; lenMs: number; onSeek: (ms: number) => void }) {
  const [w, setW] = useState(1);
  const total = Math.max(audioMs, lenMs, 1);
  const tap = (e: GestureResponderEvent) => onSeek((e.nativeEvent.locationX / w) * total - lenMs / 2);
  return (
    <Press
      onPress={tap}
      accessibilityRole="adjustable"
      accessibilityLabel={t('story.music.barA11y')}
      onLayout={(e) => setW(e.nativeEvent.layout.width || 1)}
      style={{ height: 28, borderRadius: 8, backgroundColor: colors.paperDeep, overflow: 'hidden', justifyContent: 'center' }}
    >
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: (startMs / total) * w,
          width: Math.max((lenMs / total) * w, 6),
          backgroundColor: colors.blushDeep,
          borderRadius: 8,
        }}
      />
    </Press>
  );
}

/** Elegir uno de tus audios guardados de Instagram y desde qué segundo suena (IG-21) */
function MusicSheet({
  ig,
  kind,
  videoMs,
  current,
  onPick,
  onRemove,
}: {
  ig: IgApi;
  kind: 'image' | 'video';
  videoMs: number;
  current: StoryMusic | null;
  onPick: (m: StoryMusic) => void;
  onRemove: () => void;
}) {
  const { close } = useSheet();
  const [audios, setAudios] = useState<SavedAudio[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<SavedAudio | null>(current?.audio ?? null);
  const [start, setStart] = useState(current?.startMs ?? 0);

  const lenOf = (a: SavedAudio) => musicWindow(storyLength(kind, videoMs, a.durationMs), a.durationMs, 0).durationMs;
  const len = sel ? lenOf(sel) : 0;

  // la vista previa suena el tramo elegido una y otra vez
  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.25;
  });
  const win = useRef({ start: 0, len: 0 });
  win.current = { start, len };
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const w = win.current;
    if (w.len && (currentTime * 1000 >= w.start + w.len || currentTime * 1000 < w.start - 1000)) player.currentTime = w.start / 1000;
  });

  const listen = async (a: SavedAudio, from: number) => {
    try {
      await player.replaceAsync({ uri: a.url });
      player.currentTime = from / 1000;
      player.play();
    } catch {
      // sin vista previa igual se puede elegir
    }
  };

  const load = async (after: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const page = await loadSavedAudios(ig, after);
      setAudios((list) => (after ? [...list, ...page.audios.filter((a) => !list.some((x) => x.id === a.id))] : page.audios));
      setCursor(page.cursor);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(null);
    if (current) listen(current.audio, current.startMs);
    // solo al abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (a: SavedAudio) => {
    const from = musicWindow(storyLength(kind, videoMs, a.durationMs), a.durationMs, a.highlightMs).startMs;
    setSel(a);
    setStart(from);
    listen(a, from);
  };

  const move = (ms: number) => {
    if (!sel) return;
    const next = musicWindow(len, sel.durationMs, ms).startMs;
    setStart(next);
    player.currentTime = next / 1000;
    player.play();
  };

  return (
    <SheetBody scroll title={t('story.music.title')}>
      <Muted>{t('story.music.help')}</Muted>

      {sel && (
        <View style={{ gap: 8, backgroundColor: colors.blushWash, borderRadius: 14, padding: 12 }}>
          <Text numberOfLines={1} style={{ fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 15 }}>
            {sel.title}
          </Text>
          <WindowBar audioMs={sel.durationMs} startMs={start} lenMs={len} onSeek={move} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Press onPress={() => move(start - 5000)} accessibilityRole="button" accessibilityLabel={t('story.music.backA11y')} style={chip}>
              <Text style={chipText}>{t('story.music.back')}</Text>
            </Press>
            <Text style={{ flex: 1, textAlign: 'center', fontFamily: fonts.bodySemi, color: colors.inkSoft, fontSize: 13 }}>
              {t('story.music.from', { time: mmss(start), secs: Math.round(len / 1000) })}
            </Text>
            <Press onPress={() => move(start + 5000)} accessibilityRole="button" accessibilityLabel={t('story.music.forwardA11y')} style={chip}>
              <Text style={chipText}>{t('story.music.forward')}</Text>
            </Press>
          </View>
          <Button
            label={t('story.music.use')}
            onPress={() => {
              onPick({ audio: sel, startMs: start });
              close();
            }}
          />
        </View>
      )}

      {current && (
        <Button
          label={t('story.music.remove')}
          tone="soft"
          onPress={() => {
            onRemove();
            close();
          }}
        />
      )}

      {error && <Muted style={{ color: colors.clayInk }}>{`${t('story.music.loadFailed')}: ${error}`}</Muted>}
      {!loading && !error && audios.length === 0 && <Muted>{t('story.music.empty')}</Muted>}

      <View style={{ gap: 4 }}>
        {audios.map((a) => {
          const on = sel?.id === a.id;
          return (
            <Press
              key={a.id}
              onPress={() => choose(a)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={t('story.music.playA11y', { title: a.title, artist: a.artist || t('story.music.noArtist') })}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, paddingHorizontal: 6, borderRadius: 12, backgroundColor: on ? colors.blushWash : 'transparent' }}
            >
              <Image source={a.cover ? { uri: a.cover } : null} contentFit="cover" style={{ width: 44, height: 44, borderRadius: 8, backgroundColor: colors.paperDeep }} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 14 }}>
                  {a.title}
                </Text>
                <Text numberOfLines={1} style={{ fontFamily: fonts.body, color: colors.inkSoft, fontSize: 12 }}>
                  {`${a.artist || t('story.music.noArtist')} · ${mmss(a.durationMs)}`}
                </Text>
              </View>
              <Icon name={on ? 'volume' : 'play'} size={18} color={on ? colors.rose : colors.inkFaint} />
            </Press>
          );
        })}
      </View>

      {loading && <ActivityIndicator color={colors.rose} />}
      {!loading && cursor && <Button label={t('story.music.more')} tone="soft" onPress={() => load(cursor)} />}
    </SheetBody>
  );
}

const chip = { backgroundColor: colors.card, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: colors.line } as const;
const chipText = { fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 13 } as const;

export const openMusicSheet = (
  opts: { ig: IgApi; kind: 'image' | 'video'; videoMs: number; current: StoryMusic | null; onPick: (m: StoryMusic) => void; onRemove: () => void },
  onDismiss?: () => void,
) => openSheet(() => <MusicSheet {...opts} />, { onDismiss });
