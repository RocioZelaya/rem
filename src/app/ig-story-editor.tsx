import { useEventListener } from 'expo';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { File } from 'expo-file-system';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';
import { IconButton } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { confirm, notify } from '@/components/sheets/dialogs';
import { openHighlightPicker } from '@/features/brainrot/ig/HighlightSheets';
import { useIg } from '@/features/brainrot/ig/IgBridge';
import { downloadAudio, MAX_STORY_MS, musicWindow, storyLength } from '@/features/brainrot/ig/music';
import { openMusicSheet, type StoryMusic } from '@/features/brainrot/ig/musicSheet';
import { loadMine } from '@/features/brainrot/ig/profile';
import { composeOptions, postStory, postVideoStory, type StoryStep } from '@/features/brainrot/stories';
import { fontOf, hitsText, nextAlign, TEXT_COLORS, TEXT_FONTS, TEXT_STYLES, textLook, type StoryText } from '@/features/brainrot/storyText';
// `t` es cada texto de la story en este archivo: la traducción va como `tr`
import { t as tr } from '@/i18n';
import { newId } from '@/lib/random';
import { colors, fonts } from '@/theme/tokens';
import { cancelCompose, canComposeVideo, composeStoryVideo } from '../../modules/rem-video';

const DARK = colors.viewer;

/** Lo que se muestra mientras se arma y publica una story de video (además de los pasos de siempre) */
type VideoPhase = { kind: 'capturing' } | { kind: 'downloading' } | { kind: 'composing'; pct: number } | { kind: 'processing'; secs: number };

const phaseLabel = (p: VideoPhase): string =>
  p.kind === 'composing'
    ? tr('story.steps.composing', { pct: p.pct })
    : p.kind === 'processing'
      ? tr('story.steps.processing', { secs: p.secs })
      : tr(`story.steps.${p.kind}`);

/** Video de fondo en loop (hasta los 60 s que se publican), con o sin sonido */
function VideoBackground({ uri, muted, onDuration }: { uri: string; muted: boolean; onDuration: (ms: number) => void }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = muted;
    p.timeUpdateEventInterval = 0.5;
    p.play();
  });
  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);
  // algunas galerías y la cámara no dicen cuánto dura el video: se lee del reproductor
  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'readyToPlay' && player.duration > 0) onDuration(Math.round(player.duration * 1000));
  });
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (currentTime * 1000 >= MAX_STORY_MS) player.currentTime = 0;
  });
  // textureView (como el visor de stories): así la captura del lienzo (la miniatura) incluye el cuadro del video
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      <VideoView player={player} contentFit="cover" nativeControls={false} surfaceType="textureView" style={{ flex: 1 }} />
    </View>
  );
}

/** La música elegida sonando en loop en el editor (el tramo que se va a publicar) */
function MusicPreview({ music, lenMs, paused }: { music: StoryMusic; lenMs: number; paused: boolean }) {
  const player = useVideoPlayer({ uri: music.audio.url }, (p) => {
    p.timeUpdateEventInterval = 0.25;
    p.currentTime = music.startMs / 1000;
  });
  useEffect(() => {
    player.currentTime = music.startMs / 1000;
    if (paused) player.pause();
    else player.play();
  }, [player, music.startMs, paused]);
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (currentTime * 1000 >= music.startMs + lenMs) player.currentTime = music.startMs / 1000;
  });
  return null;
}

const stepLabel = (s: StoryStep): string => (s === 'publicada' ? tr('ig.storyEditor.published') : tr(`ig.steps.${s}`));

/** Posición, escala, giro y tamaño medido de cada texto, compartidos con los gestos (corren en el hilo de UI) */
type Tf = { x: number; y: number; s: number; r: number; w: number; h: number };

/** Un texto sobre la foto. No tiene gestos propios: los gestos van en todo el lienzo (ver StoryEditor) */
function Layer({
  t,
  tfs,
  active,
  over,
  onSize,
}: {
  t: StoryText;
  tfs: SharedValue<Record<string, Tf>>;
  active: SharedValue<string>;
  over: SharedValue<boolean>;
  onSize: (id: string, w: number, h: number) => void;
}) {
  const style = useAnimatedStyle(() => {
    const f = tfs.value[t.id];
    if (!f) return { opacity: 0 };
    const trash = over.value && active.value === t.id;
    return {
      opacity: trash ? 0.5 : 1,
      transform: [{ translateX: f.x - f.w / 2 }, { translateY: f.y - f.h / 2 }, { rotate: `${f.r}rad` }, { scale: trash ? f.s * 0.6 : f.s }],
    };
  });
  const look = textLook(t);
  return (
    <Animated.View
      pointerEvents="none"
      onLayout={(e) => onSize(t.id, e.nativeEvent.layout.width, e.nativeEvent.layout.height)}
      style={[{ position: 'absolute', left: 0, top: 0, maxWidth: 320 }, style]}
    >
      <View style={look.box}>
        <Text style={look.text}>{t.text}</Text>
      </View>
    </Animated.View>
  );
}

/** Escribir un texto nuevo o cambiar uno: estilo de letra, color y alineación, como en Instagram */
function TextEditor({ t, onDone }: { t: StoryText; onDone: (t: StoryText) => void }) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(t);
  const look = textLook(draft);
  const style = TEXT_STYLES.find((s) => s.key === draft.style)!;
  const cycleStyle = () => {
    const i = TEXT_STYLES.findIndex((s) => s.key === draft.style);
    setDraft({ ...draft, style: TEXT_STYLES[(i + 1) % TEXT_STYLES.length].key });
  };
  return (
    <KeyboardAvoidingView behavior="padding" style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(29,26,25,0.72)' }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Press onPress={cycleStyle} accessibilityRole="button" accessibilityLabel={tr('ig.storyEditor.styleA11y', { style: style.label })} style={pill}>
          <Text style={{ fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 14 }}>{tr('ig.storyEditor.style', { style: style.label })}</Text>
        </Press>
        <Press
          onPress={() => setDraft({ ...draft, align: nextAlign(draft.align) })}
          accessibilityRole="button"
          accessibilityLabel={tr('ig.storyEditor.alignA11y', { align: tr(`ig.storyEditor.alignName.${draft.align}`) })}
          style={pill}
        >
          <Text style={{ fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 14 }}>{tr(`ig.storyEditor.alignShort.${draft.align}`)}</Text>
        </Press>
        <View style={{ flex: 1 }} />
        <Press onPress={() => onDone(draft)} accessibilityRole="button" accessibilityLabel={tr('ig.storyEditor.doneA11y')} style={[pill, { backgroundColor: colors.rose }]}>
          <Text style={{ fontFamily: fonts.bodyBold, color: colors.white, fontSize: 14 }}>{tr('common.done')}</Text>
        </Press>
      </View>
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24 }}>
        <View style={[look.box, { alignSelf: draft.align === 'center' ? 'center' : draft.align === 'left' ? 'flex-start' : 'flex-end' }]}>
          <TextInput
            autoFocus
            multiline
            value={draft.text}
            onChangeText={(text) => setDraft({ ...draft, text })}
            placeholder={tr('ig.storyEditor.placeholder')}
            placeholderTextColor="rgba(255,255,255,0.5)"
            style={[look.text, { padding: 0, minWidth: 40 }]}
          />
        </View>
      </View>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingTop: 10, alignItems: 'flex-start' }}
      >
        {TEXT_FONTS.map((f) => {
          const on = fontOf(draft) === f.key;
          return (
            <Press
              key={f.key}
              onPress={() => setDraft({ ...draft, font: f.key })}
              accessibilityRole="button"
              accessibilityLabel={tr('ig.storyEditor.fontA11y', { font: f.label })}
              accessibilityState={{ selected: on }}
              style={[pill, { alignItems: 'center', justifyContent: 'center', minWidth: 64, height: 56, backgroundColor: on ? colors.white : 'rgba(255,253,246,0.18)' }]}
            >
              <Text style={{ fontFamily: f.family, fontSize: 17, lineHeight: 24, color: on ? colors.ink : colors.white }}>{'Aa'}</Text>
              <Text style={{ fontFamily: fonts.bodySemi, fontSize: 10, color: on ? colors.inkSoft : 'rgba(255,255,255,0.8)' }}>{f.label}</Text>
            </Press>
          );
        })}
      </ScrollView>
      <View style={{ flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 10, paddingVertical: 12, paddingHorizontal: 12 }}>
        {TEXT_COLORS.map((c) => (
          <Press
            key={c}
            onPress={() => setDraft({ ...draft, color: c })}
            accessibilityRole="button"
            accessibilityLabel={`Color ${c}`}
            accessibilityState={{ selected: draft.color === c }}
            style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c, borderWidth: draft.color === c ? 3 : 2, borderColor: colors.white }}
          />
        ))}
      </View>
    </KeyboardAvoidingView>
  );
}

const pill = { backgroundColor: colors.card, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 } as const;

/** Borra una captura temporal (react-native-view-shot no las borra nunca); si no se puede, queda para el sistema */
function dropTmp(uri: string | undefined) {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // no importa: es un archivo del caché
  }
}

/** La foto elegida a pantalla completa (9:16) con textos encima; "publicar" la sube como story */
export default function StoryEditor() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const params = useLocalSearchParams<{ uri: string; kind?: string; durationMs?: string }>();
  const uri = params.uri;
  const isVideo = params.kind === 'video';
  // la duración que dio el selector; si no la dio (0), la del reproductor del fondo
  const [loadedMs, setLoadedMs] = useState(0);
  const videoMs = Number(params.durationMs) || loadedMs;
  // video y música necesitan armar un mp4 en el teléfono (módulo rem-video, solo Android)
  const canVideo = canComposeVideo();
  const layer = useRef<View>(null);
  const [muted, setMuted] = useState(false);
  const [music, setMusic] = useState<StoryMusic | null>(null);
  const [musicSheetOpen, setMusicSheetOpen] = useState(false);
  const [phase, setPhase] = useState<VideoPhase | null>(null);
  const musicLen = music ? musicWindow(storyLength(isVideo ? 'video' : 'image', videoMs, music.audio.durationMs), music.audio.durationMs, 0).durationMs : 0;

  // las stories de video llegan hasta 60 s: se avisa que se usan los primeros 60
  useEffect(() => {
    if (isVideo && videoMs > MAX_STORY_MS + 500) notify(tr('story.longVideo.title'), tr('story.longVideo.msg', { secs: Math.round(videoMs / 1000) }));
  }, [isVideo, videoMs]);
  // el lienzo es 9:16 y entra en la pantalla (lo que se ve es lo que se publica)
  const canvasW = Math.min(width, ((height - insets.top - insets.bottom - 70) * 9) / 16);
  const canvasH = (canvasW * 16) / 9;
  const canvas = useRef<View>(null);
  const [texts, setTexts] = useState<StoryText[]>([]);
  const [editing, setEditing] = useState<StoryText | null>(null);
  const [drag, setDrag] = useState<{ on: boolean; over: boolean }>({ on: false, over: false });
  const [step, setStep] = useState<StoryStep | null>(null);
  const busy = !!step && step !== 'publicada';
  const ig = useIg();

  const add = (x = canvasW / 2, y = canvasH / 2) =>
    setEditing({ id: newId(), text: '', x, y, scale: 1, rotation: 0, color: colors.white, style: 'clasico', font: 'nunito', align: 'center' });

  const doneEditing = (t: StoryText) => {
    setEditing(null);
    setTexts((list) => (t.text.trim() ? (list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t]) : list.filter((x) => x.id !== t.id)));
  };

  // dos toques rápidos veían el mismo `busy` del render anterior y arrancaban dos publicaciones
  const publishing = useRef(false);
  // si salís del editor mientras se arma el video, se cancela (si no, el siguiente decía "ya se está armando otro")
  useEffect(() => () => void cancelCompose()?.catch(() => {}), []);

  const publish = async () => {
    if (busy || publishing.current || !canvas.current) return;
    publishing.current = true;
    try {
      await publishInner();
    } finally {
      publishing.current = false;
    }
  };

  const publishInner = async () => {
    if (isVideo || music) return publishVideo();
    if (!(await confirm({ title: tr('ig.storyEditor.confirmTitle'), message: tr('ig.storyEditor.confirmMsg'), confirmLabel: tr('ig.publish') }))) return;
    let shot: string | undefined;
    try {
      setStep('preparando');
      shot = await captureRef(canvas, { format: 'jpg', quality: 0.92, width: 1080, height: 1920, result: 'tmpfile' });
      publishedAt.current = Date.now();
      // lo que queda en "publicadas desde rem" es la copia que arma postStory: la captura se puede borrar
      await postStory(shot, setStep);
      // el círculo de "tu story" de la fila se prende
      loadMine(ig).catch(() => {});
    } catch (e) {
      setStep(null);
      notify(tr('ig.storyEditor.publishFailed'), e instanceof Error ? e.message : String(e));
    } finally {
      dropTmp(shot);
    }
  };

  /**
   * Video, o foto con música: primero se arma el mp4 en el teléfono (con progreso) y recién ahí se confirma y se publica.
   * Así se puede ver que quedó armado antes de subir nada.
   */
  const publishVideo = async () => {
    if (!canVideo) return notify(tr('story.errors.composeFailed'), tr('story.errors.noModule'));
    setStep('preparando');
    let failed: 'story.errors.composeFailed' | 'story.errors.downloadFailed' | 'ig.storyEditor.publishFailed' = 'story.errors.composeFailed';
    // las capturas son archivos temporales: se borran al terminar, salvo la miniatura de una story publicada
    let shot: string | undefined;
    let overlayPng: string | undefined;
    let posted = false;
    try {
      setPhase({ kind: 'capturing' });
      // miniatura para "publicadas desde rem" (y, con una foto, la foto con los textos que se publica)
      shot = await captureRef(canvas, { format: 'jpg', quality: 0.92, width: 1080, height: 1920, result: 'tmpfile' });
      // con un video los textos van aparte, como PNG transparente encima
      overlayPng = isVideo && texts.length && layer.current ? await captureRef(layer, { format: 'png', width: 1080, height: 1920, result: 'tmpfile' }) : undefined;
      let track: { uri: string; startMs: number; durationMs: number } | undefined;
      if (music) {
        setPhase({ kind: 'downloading' });
        failed = 'story.errors.downloadFailed';
        track = { uri: await downloadAudio(music.audio), startMs: music.startMs, durationMs: musicLen };
        failed = 'story.errors.composeFailed';
      }
      setPhase({ kind: 'composing', pct: 0 });
      const opts = composeOptions({ kind: isVideo ? 'video' : 'image', uri: isVideo ? uri : shot, videoMs, muted, overlayPng, music: track });
      const out = await composeStoryVideo(opts, (p) => setPhase({ kind: 'composing', pct: Math.round(p * 100) }));
      if (__DEV__) console.log('rem-video: mp4 listo', out.uri, Math.round(out.size / 1024), 'KB', out.durationMs, 'ms');
      setPhase(null);
      setStep(null);
      const ok = await confirm({
        title: tr('ig.storyEditor.confirmTitle'),
        message: tr('story.confirmMsg', { secs: Math.round(out.durationMs / 1000) }),
        confirmLabel: tr('ig.publish'),
      });
      if (!ok) return;
      failed = 'ig.storyEditor.publishFailed';
      publishedAt.current = Date.now();
      // cada paso nuevo borra el detalle del anterior (los segundos de "procesando")
      const onStep = (s: StoryStep) => {
        setPhase(null);
        setStep(s);
      };
      await postVideoStory(out.uri, shot, onStep, (secs) => setPhase({ kind: 'processing', secs }));
      // la miniatura quedó anotada en "publicadas desde rem": esa no se borra
      posted = true;
      loadMine(ig).catch(() => {});
    } catch (e) {
      setStep(null);
      setPhase(null);
      // cancelado al salir del editor: no hay nada que avisar
      if ((e as { code?: string })?.code === 'ERR_REM_VIDEO_CANCELLED') return;
      notify(tr(failed), e instanceof Error ? e.message : String(e));
    } finally {
      dropTmp(overlayPng);
      if (!posted) dropTmp(shot);
    }
  };

  const pickMusic = () => {
    setMusicSheetOpen(true);
    openMusicSheet(
      { ig, kind: isVideo ? 'video' : 'image', videoMs, current: music, onPick: setMusic, onRemove: () => setMusic(null) },
      () => setMusicSheetOpen(false),
    );
  };

  /** Después de publicar: destacarla (se busca la story nueva en tu perfil de la web) */
  const publishedAt = useRef(0);
  const [finding, setFinding] = useState(false);
  const highlightIt = async () => {
    if (finding) return;
    setFinding(true);
    try {
      // Instagram tarda unos segundos en mostrarla en la web
      let pk: string | undefined;
      for (let k = 0; k < 4 && !pk; k++) {
        if (k) await new Promise((r) => setTimeout(r, 2500));
        const mine = await loadMine(ig);
        pk = mine?.items.filter((x) => x.takenAt * 1000 >= publishedAt.current - 120000).sort((a, b) => b.takenAt - a.takenAt)[0]?.pk;
      }
      if (!pk) throw new Error(tr('ig.storyEditor.notYetVisible'));
      openHighlightPicker(ig, [pk], () => router.back());
    } catch (e) {
      notify(tr('ig.storyEditor.highlightFailed'), e instanceof Error ? e.message : String(e));
    } finally {
      setFinding(false);
    }
  };

  // el tacho aparece abajo mientras arrastrás un texto
  const trashTop = insets.top + 8 + canvasH - 110;

  // lo que necesitan los gestos, del lado de la UI: transformaciones, orden (de atrás para adelante) y el texto que se está tocando
  const tfs = useSharedValue<Record<string, Tf>>({});
  const order = useSharedValue<string[]>([]);
  const active = useSharedValue('');
  const over = useSharedValue(false);
  const panning = useSharedValue(false);

  // los tamaños medidos van aparte: onLayout puede llegar antes que el texto esté en `tfs`
  const sizes = useRef<Record<string, { w: number; h: number }>>({});
  useEffect(() => {
    const next: Record<string, Tf> = {};
    for (const t of texts) {
      const old = tfs.value[t.id];
      const size = sizes.current[t.id] ?? { w: 0, h: 0 };
      // el que estás arrastrando sigue como está en el hilo de UI (si no, saltaría unos cuadros)
      next[t.id] = old && panning.value && active.value === t.id ? old : { x: t.x, y: t.y, s: t.scale, r: t.rotation, ...size };
    }
    tfs.value = next;
    order.value = texts.filter((t) => t.id !== editing?.id).map((t) => t.id);
  }, [texts, editing, tfs, order, panning, active]);

  const onSize = (id: string, w: number, h: number) => {
    sizes.current[id] = { w, h };
    const f = tfs.value[id];
    if (f && (f.w !== w || f.h !== h)) tfs.value = { ...tfs.value, [id]: { ...f, w, h } };
  };

  // las funciones de JS cambian en cada dibujo; los gestos las leen de acá (así no se rearman a mitad de un gesto)
  const calls = useRef({
    commit: (_id: string, _p: Partial<StoryText>) => {},
    edit: (_id: string) => {},
    addAt: (_x: number, _y: number) => {},
    drag: (_on: boolean, _over: boolean, _id: string) => {},
  });
  calls.current = {
    commit: (id, p) => setTexts((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x))),
    edit: (id) => {
      const t = texts.find((x) => x.id === id);
      if (t) setEditing(t);
    },
    addAt: (x, y) => add(x, y),
    drag: (on, overTrash, id) => {
      setDrag({ on, over: overTrash });
      if (!on && overTrash) setTexts((l) => l.filter((x) => x.id !== id));
    },
  };
  const commitJS = (id: string, p: Partial<StoryText>) => calls.current.commit(id, p);
  const editJS = (id: string) => calls.current.edit(id);
  const addJS = (x: number, y: number) => calls.current.addAt(x, y);
  const dragJS = (on: boolean, overTrash: boolean, id: string) => calls.current.drag(on, overTrash, id);

  // Como en Instagram: un dedo arrastra el texto que tocaste; dos dedos (en cualquier parte de la foto) agrandan y giran
  // el texto que está debajo o, si no hay, el último que tocaste; tocar un texto lo edita y tocar la foto agrega uno.
  const gesture = useMemo(() => {
    const pick = (px: number, py: number) => {
      'worklet';
      const ids = order.value;
      for (let i = ids.length - 1; i >= 0; i--) {
        const f = tfs.value[ids[i]];
        if (f && hitsText(px, py, { x: f.x, y: f.y, w: f.w, h: f.h, scale: f.s, rotation: f.r })) return ids[i];
      }
      return '';
    };
    const patch = (p: Partial<Tf>) => {
      'worklet';
      const f = tfs.value[active.value];
      if (f) tfs.value = { ...tfs.value, [active.value]: { ...f, ...p } };
    };
    const commit = () => {
      'worklet';
      const f = tfs.value[active.value];
      if (f) runOnJS(commitJS)(active.value, { x: f.x, y: f.y, scale: f.s, rotation: f.r });
    };
    const pan = Gesture.Pan()
      .averageTouches(true)
      .onBegin((e) => {
        const id = pick(e.x, e.y);
        panning.value = id !== '';
        if (id) active.value = id;
      })
      .onStart(() => {
        if (panning.value) runOnJS(dragJS)(true, false, active.value);
      })
      .onChange((e) => {
        if (!panning.value) return;
        const f = tfs.value[active.value];
        if (!f) return;
        patch({ x: f.x + e.changeX, y: f.y + e.changeY });
        const now = e.absoluteY > trashTop;
        if (now !== over.value) {
          over.value = now;
          runOnJS(dragJS)(true, now, active.value);
        }
      })
      .onFinalize(() => {
        if (!panning.value) return;
        runOnJS(dragJS)(false, over.value, active.value);
        if (!over.value) commit();
        over.value = false;
        panning.value = false;
      });
    const pinch = Gesture.Pinch()
      .onStart((e) => {
        const id = pick(e.focalX, e.focalY);
        if (id) active.value = id;
      })
      .onChange((e) => {
        const f = tfs.value[active.value];
        if (f) patch({ s: Math.min(Math.max(f.s * e.scaleChange, 0.4), 6) });
      })
      .onFinalize(commit);
    const rotate = Gesture.Rotation()
      .onChange((e) => {
        const f = tfs.value[active.value];
        if (f) patch({ r: f.r + e.rotationChange });
      })
      .onFinalize(commit);
    const tap = Gesture.Tap().onEnd((e) => {
      const id = pick(e.x, e.y);
      if (id) runOnJS(editJS)(id);
      else runOnJS(addJS)(e.x, e.y);
    });
    return Gesture.Race(tap, Gesture.Simultaneous(pan, pinch, rotate));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trashTop]);

  return (
    <View style={{ flex: 1, backgroundColor: DARK, paddingTop: insets.top + 8, alignItems: 'center' }}>
      <GestureDetector gesture={gesture}>
        <View ref={canvas} collapsable={false} style={{ width: canvasW, height: canvasH, overflow: 'hidden', backgroundColor: '#000' }}>
          {isVideo ? <VideoBackground uri={uri} muted={muted || !!music || musicSheetOpen} onDuration={setLoadedMs} /> : <Image source={{ uri }} contentFit="cover" style={{ position: 'absolute', inset: 0 }} />}
          {/* la capa de textos sola: con un video se publica como PNG transparente encima */}
          <View ref={layer} collapsable={false} pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
            {texts.map((t) => (editing?.id === t.id ? null : <Layer key={t.id} t={t} tfs={tfs} active={active} over={over} onSize={onSize} />))}
          </View>
        </View>
      </GestureDetector>

      {music && <MusicPreview key={`${music.audio.id}-${music.startMs}`} music={music} lenMs={musicLen} paused={musicSheetOpen || !!editing || !!step} />}

      {!drag.on && !editing && (
        <View style={{ position: 'absolute', top: insets.top + 16, left: 12, right: 12, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <IconButton name="close" label={tr('common.Close')} color={colors.white} onPress={() => router.back()} />
            <View style={{ flex: 1 }} />
            {isVideo && !music && (
              <Press
                onPress={() => setMuted((m) => !m)}
                accessibilityRole="button"
                accessibilityLabel={muted ? tr('story.sound.unmuteA11y') : tr('story.sound.muteA11y')}
                accessibilityState={{ selected: muted }}
                style={[pill, { paddingHorizontal: 10 }]}
              >
                <Icon name={muted ? 'volumeOff' : 'volume'} size={18} color={colors.ink} />
              </Press>
            )}
            {canVideo && (
              <Press onPress={pickMusic} accessibilityRole="button" accessibilityLabel={tr('story.music.a11y')} style={pill}>
                <Text style={{ fontFamily: fonts.title, color: colors.ink, fontSize: 15 }}>{`♪ ${tr('story.music.button')}`}</Text>
              </Press>
            )}
            <Press onPress={() => add()} accessibilityRole="button" accessibilityLabel={tr('ig.storyEditor.addText')} style={pill}>
              <Text style={{ fontFamily: fonts.title, color: colors.ink, fontSize: 16 }}>{'Aa'}</Text>
            </Press>
          </View>
          {music && (
            <Press
              onPress={pickMusic}
              accessibilityRole="button"
              accessibilityLabel={tr('story.music.chipA11y', { title: music.audio.title })}
              style={{ alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '80%', backgroundColor: 'rgba(29,26,25,0.55)', borderRadius: 16, padding: 4, paddingRight: 12 }}
            >
              <Image source={music.audio.cover ? { uri: music.audio.cover } : null} style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: colors.paperDeep }} />
              <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.bodyBold, color: colors.white, fontSize: 13 }}>
                {`${music.audio.title} · ${music.audio.artist || tr('story.music.noArtist')}`}
              </Text>
            </Press>
          )}
          {isVideo && muted && !music && (
            <Text
              style={{
                alignSelf: 'flex-end',
                fontFamily: fonts.bodySemi,
                color: colors.white,
                fontSize: 12,
                backgroundColor: 'rgba(29,26,25,0.55)',
                borderRadius: 10,
                paddingHorizontal: 8,
                paddingVertical: 3,
                overflow: 'hidden',
              }}
            >
              {tr('story.sound.muted')}
            </Text>
          )}
        </View>
      )}

      {drag.on && (
        <View pointerEvents="none" style={{ position: 'absolute', top: trashTop + 30, alignSelf: 'center' }}>
          <View
            style={{
              width: drag.over ? 64 : 52,
              height: drag.over ? 64 : 52,
              borderRadius: 32,
              backgroundColor: drag.over ? colors.rose : 'rgba(255,255,255,0.25)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="trash" size={24} color={colors.white} />
          </View>
        </View>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, paddingHorizontal: 16, alignSelf: 'stretch' }}>
        <Text style={{ flex: 1, fontFamily: fonts.bodySemi, color: 'rgba(255,255,255,0.75)', fontSize: 13 }}>
          {phase ? phaseLabel(phase) : step ? stepLabel(step) : texts.length ? tr('ig.storyEditor.dragHint') : tr('ig.storyEditor.tapHint')}
        </Text>
        {step === 'publicada' ? (
          <>
            <Pressable
              onPress={highlightIt}
              disabled={finding}
              accessibilityRole="button"
              accessibilityLabel={tr('ig.storyEditor.highlightA11y')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 }}
            >
              {finding && <ActivityIndicator color={colors.white} size="small" />}
              <Text style={{ fontFamily: fonts.bodyBold, color: colors.white, fontSize: 15 }}>{tr('ig.highlight')}</Text>
            </Pressable>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel={tr('ig.storyEditor.doneA11y')}
              style={{ backgroundColor: colors.rose, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10 }}
            >
              <Text style={{ fontFamily: fonts.bodyBold, color: colors.white, fontSize: 15 }}>{tr('common.done')}</Text>
            </Pressable>
          </>
        ) : (
          <Pressable
            onPress={publish}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={tr('ig.storyEditor.publishA11y')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.rose, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, opacity: busy ? 0.7 : 1 }}
          >
            {busy && <ActivityIndicator color={colors.white} size="small" />}
            <Text style={{ fontFamily: fonts.bodyBold, color: colors.white, fontSize: 15 }}>{tr('ig.publish')}</Text>
          </Pressable>
        )}
      </View>

      {editing && <TextEditor t={editing} onDone={doneEditing} />}
    </View>
  );
}
