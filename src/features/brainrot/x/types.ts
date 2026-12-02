/** Video o gif de un tweet, alineado con `media` (null = foto) */
export interface TweetVideo {
  url: string;
  gif: boolean;
  durationMs?: number;
}

/** Tweet citado adentro de otro: sin contadores ni botones */
export interface QuotedTweet {
  /** Puede faltar si X no muestra un link al tweet citado */
  id: string | null;
  url: string | null;
  name: string;
  handle: string;
  avatar: string | null;
  text: string;
  time: string | null;
  media: string[];
  videos?: (TweetVideo | null)[];
  /** idioma que detectó X ("en", "es", "und"…) */
  lang?: string;
}

/** Un tweet tal como lo lee el script de x.com */
export interface Tweet {
  id: string;
  url: string;
  name: string;
  handle: string;
  avatar: string | null;
  text: string;
  /** ISO 8601 */
  time: string | null;
  media: string[];
  hasVideo: boolean;
  /** "Fulana reposteó", etc. */
  social: string | null;
  /** usuario que lo retwitteó, si llegó como retweet (el tweet es el original) */
  retweetedBy?: string | null;
  /** id del retweet (para ordenar un perfil por cuándo se retwitteó) */
  sortId?: string;
  quoted?: QuotedTweet | null;
  /** Contadores tal como los muestra X ("1,2 mil") */
  replies: string;
  retweets: string;
  likes: string;
  liked: boolean;
  retweeted: boolean;
  /** En tus guardados de X */
  bookmarked?: boolean;
  /** Contadores como número (de los datos públicos o del aria-label); si faltan se muestra el texto */
  likeCount?: number;
  replyCount?: number;
  retweetCount?: number;
  /** ancho/alto de cada foto */
  mediaRatios?: number[];
  /** video o gif de cada elemento de `media` (null = foto) */
  videos?: (TweetVideo | null)[];
  /** ya se le sumaron los datos públicos */
  enriched?: boolean;
  /** a qué tweet responde (si es una respuesta) */
  inReplyToId?: string | null;
  inReplyToHandle?: string | null;
  /** idioma que detectó X ("en", "es", "und"…) */
  lang?: string;
}

export interface Thread {
  tweet: Tweet;
  replies: Tweet[];
  /** para pedir más respuestas (el TweetDetail de x.com con otro cursor); null = no hay más */
  more: ThreadMore | null;
  /** X dice que hay respuestas (reply_count) pero no mandó ninguna: la sheet lo explica y deja reintentar */
  missing?: boolean;
}

/** La página siguiente de un hilo: el pedido TweetDetail que hizo x.com y el cursor de abajo */
export interface ThreadMore {
  query: string;
  cursor: string;
}

export type XToggle = 'like' | 'unlike' | 'retweet' | 'unretweet' | 'bookmark' | 'unbookmark';

/** Cuenta con la sesión abierta en x.com */
export interface XAccount {
  handle: string;
  name: string;
  avatar: string | null;
}

export interface XFeedResult {
  tweets: Tweet[];
  /** null si la página no dejó ver la cuenta */
  me: (Partial<XAccount> & { uid?: string | null }) | null;
}
