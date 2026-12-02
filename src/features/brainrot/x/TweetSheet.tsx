import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { Field } from '@/components/Field';
import { SheetBody } from '@/components/sheets/SheetBody';
import { openSheet } from '@/components/sheets/store';
import { Label, Muted } from '@/components/Text';
import { t as tr } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { holdXPause } from '../useXBudget';
import { openXUser } from './nav';
import { enrichTweets, toggleTweet, translateTweets, useXStore } from './store';
import { TweetCard } from './TweetCard';
import { useX, XError } from './XBridge';
import { threadTree, type ReplyNode } from './timeline';
import type { QuotedTweet, ThreadMore, Tweet } from './types';

function TweetDetail({ id }: { id: string }) {
  const api = useX();
  const tweet = useXStore((s) => s.tweets[id]);
  const upsert = useXStore((s) => s.upsert);
  const [replies, setReplies] = useState<Tweet[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // página siguiente del hilo ("ver más respuestas") y si X dijo que hay respuestas pero no las mandó
  const [more, setMore] = useState<ThreadMore | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  /** errores de "ver más" y de responder: van aparte para que "reintentar" (recargar el hilo) sea solo del hilo */
  const [moreError, setMoreError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const alive = useRef(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  // a quién se responde: al tweet principal o a una respuesta que se tocó
  const [target, setTarget] = useState<Tweet | null>(null);

  // leer las respuestas no cuenta: mientras el hilo está abierto el reloj de la visita se para (X-03)
  useEffect(() => holdXPause(), []);

  /** Respuestas nuevas al store (sin pisar las ya completadas), con datos públicos y traducción */
  const keep = useCallback(
    (list: Tweet[]) => {
      list.forEach((r) => !useXStore.getState().tweets[r.id]?.enriched && upsert(r));
      enrichTweets(list.map((r) => r.id));
      translateTweets(api, list);
    },
    [api, upsert],
  );

  const load = useCallback(() => {
    setError(null);
    setReplies(null);
    setMissing(false);
    api
      .thread(id)
      .then((t) => {
        if (!alive.current) return;
        // Lo de la página del tweet no pisa lo que ya se sabía (fotos, cita y contadores públicos)
        const known = useXStore.getState().tweets[id];
        if (t.tweet) upsert(known?.enriched ? { ...known, liked: t.tweet.liked, retweeted: t.tweet.retweeted, bookmarked: t.tweet.bookmarked ?? known.bookmarked } : t.tweet);
        setReplies(t.replies);
        setMore(t.more);
        setMissing(!!t.missing);
        enrichTweets([id]);
        keep(t.tweet ? [t.tweet, ...t.replies] : t.replies);
      })
      .catch((e: XError) => alive.current && setError(e.code === 'login' ? tr('x.sessionClosed') : tr('x.thread.repliesFailedWhy', { reason: e.message })));
  }, [api, id, keep, upsert]);

  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  /** "ver más respuestas": la página siguiente del hilo, como cuando se baja en x.com */
  const loadMore = async () => {
    if (!more || loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await api.threadMore(id, more);
      if (!alive.current) return;
      setReplies((cur) => {
        const seen = new Set((cur ?? []).map((r) => r.id));
        return [...(cur ?? []), ...page.replies.filter((r) => !seen.has(r.id))];
      });
      setMore(page.more);
      if (page.replies.length) setMissing(false);
      keep(page.replies);
    } catch (e) {
      if (alive.current) setMoreError(e instanceof XError && e.code === 'login' ? tr('x.sessionClosed') : tr('x.thread.moreFailed'));
    } finally {
      if (alive.current) setLoadingMore(false);
    }
  };

  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    setSendError(null);
    try {
      await api.reply(target?.id ?? id, t);
      setSent((s) => [...s, t]);
      setText('');
    } catch (e) {
      if (alive.current) setSendError(e instanceof XError ? e.message : tr('x.thread.replyFailed'));
    } finally {
      setSending(false);
    }
  };

  if (!tweet) return null;

  return (
    <SheetBody scroll title={tr('x.thread.title')}>
      <TweetCard tweet={tweet} onToggle={(a) => toggleTweet(api, tweet, a)} onOpenQuote={openQuoted} />

      {target && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Muted style={{ flex: 1 }}>
            {tr('x.thread.replyingTo')} <Text style={{ color: colors.moss, fontFamily: fonts.bodySemi }}>@{target.handle}</Text>
          </Muted>
          <IconButton name="close" size={16} label={tr('x.thread.backToMain')} color={colors.inkSoft} onPress={() => setTarget(null)} />
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Field
            value={text}
            onChangeText={setText}
            placeholder={target ? tr('x.thread.replyTo', { handle: target.handle }) : tr('x.thread.reply')}
            multiline
            style={{ minHeight: 46, maxHeight: 120 }}
            maxLength={280}
          />
        </View>
        {sending ? (
          <ActivityIndicator color={colors.moss} style={{ width: 40, height: 46 }} />
        ) : (
          <IconButton name="send" label={tr('x.thread.send')} color={text.trim() ? colors.moss : colors.inkFaint} onPress={send} />
        )}
      </View>
      {sendError && <Muted style={{ color: colors.clayInk }}>{sendError}</Muted>}
      {sent.map((s, i) => (
        <Muted key={i} style={{ color: colors.moss }}>
          {tr('x.thread.replied', { text: s })}
        </Muted>
      ))}

      <Label>{tr('x.thread.replies')}</Label>
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
      {!replies && !error && <ActivityIndicator color={colors.moss} />}
      {replies?.length === 0 && !missing && !more && <Muted>{tr('x.thread.noReplies')}</Muted>}
      {/* X dice que hay respuestas pero no mandó ninguna: el motivo y reintentar (X-08) */}
      {replies?.length === 0 && missing && !more && (
        <Muted>{tr('x.thread.missing', { n: tweet.replyCount ?? 0 })}</Muted>
      )}
      {replies && threadTree(id, replies).map((n) => <ReplyBranch key={n.tweet.id} node={n} depth={0} onReply={setTarget} />)}
      {moreError && <Muted style={{ color: colors.clayInk }}>{moreError}</Muted>}
      {replies && more && (loadingMore ? <ActivityIndicator color={colors.moss} /> : <Button label={tr('x.thread.moreReplies')} tone="soft" onPress={loadMore} />)}
      {(error || (replies?.length === 0 && missing && !more)) && <Button label={tr('common.retry')} tone="soft" onPress={load} />}
    </SheetBody>
  );
}

/** Una respuesta y, colgando con una línea, las que le responden (como en X) */
function ReplyBranch({ node, depth, onReply }: { node: ReplyNode; depth: number; onReply: (t: Tweet) => void }) {
  const api = useX();
  const t = useXStore((s) => s.tweets[node.tweet.id]) ?? node.tweet;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 4 }}>
        {!!t.inReplyToHandle && (
          <Muted style={{ fontSize: 12, marginLeft: 4 }}>
            {tr('x.thread.replyingTo')}{' '}
            <Text
              style={{ color: colors.moss, fontFamily: fonts.bodySemi }}
              onPress={() => openXUser(t.inReplyToHandle)}
              accessibilityRole="link"
              accessibilityLabel={tr('x.card.viewProfile', { name: `@${t.inReplyToHandle}` })}
            >
              @{t.inReplyToHandle}
            </Text>
          </Muted>
        )}
        <TweetCard compact tweet={t} onToggle={(a) => toggleTweet(api, t, a)} onOpenQuote={openQuoted} onOpen={() => onReply(t)} />
      </View>
      {node.children.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 10, marginLeft: depth < 3 ? 14 : 0 }}>
          <View style={{ width: 2, borderRadius: 1, backgroundColor: colors.sage }} />
          <View style={{ flex: 1, gap: 8 }}>
            {node.children.map((c) => (
              <ReplyBranch key={c.tweet.id} node={c} depth={depth + 1} onReply={onReply} />
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

export const openTweetSheet = (id: string) => openSheet(() => <TweetDetail id={id} />);

/** Abre el tweet citado: se muestra lo que ya se sabe y la sheet completa el resto */
export function openQuoted(q: QuotedTweet) {
  if (!q.id) return;
  const { tweets, upsert } = useXStore.getState();
  if (!tweets[q.id]) {
    upsert({
      ...q,
      id: q.id,
      url: q.url ?? `https://x.com/i/status/${q.id}`,
      hasVideo: false,
      social: null,
      quoted: null,
      replies: '',
      retweets: '',
      likes: '',
      liked: false,
      retweeted: false,
    });
  }
  openTweetSheet(q.id);
}
