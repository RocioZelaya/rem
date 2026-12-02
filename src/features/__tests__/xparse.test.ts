/**
 * @jest-environment jsdom
 */
import { PRELUDE, SELECTORS } from '../brainrot/x/scripts';

// jsdom no implementa innerText: alcanza con el texto plano
Object.defineProperty(HTMLElement.prototype, 'innerText', {
  get(this: HTMLElement) {
    return this.textContent;
  },
});

type Api = {
  parse: (a: Element) => Record<string, any> | null;
  pendingMedia: (a: Element) => boolean;
  focal: (id: string) => Element | null;
  whoAmI: () => { handle: string | null; name: string | null } | null;
};
const load = () => new Function(`${PRELUDE}; return { parse: parse, pendingMedia: pendingMedia, focal: focal, whoAmI: whoAmI };`)() as Api;

const user = (name: string, handle: string) => `<div data-testid="User-Name"><span>${name}</span>
<span>@${handle}</span></div>`;

const ARTICLE = `
<div data-testid="cellInnerDiv">
  <article data-testid="tweet">
    <div data-testid="socialContext">Amiga reposteó</div>
    <img src="https://pbs.twimg.com/profile_images/1/a_normal.jpg">
    ${user('Lu', 'lu')}
    <a href="https://x.com/lu/status/111"><time datetime="2026-10-25T10:00:00.000Z">1h</time></a>
    <div data-testid="tweetText">mirá esto</div>
    <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/AAA?format=jpg&name=small"></div>
    <div role="link" tabindex="0">
      <img src="https://pbs.twimg.com/profile_images/2/b_normal.jpg">
      ${user('Sol', 'sol')}
      <time datetime="2026-10-24T09:00:00.000Z">ayer</time>
      <div data-testid="tweetText">el tweet citado</div>
      <a href="/sol/status/222/photo/1"><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/BBB?format=jpg&name=small"></div></a>
    </div>
    <button data-testid="reply">3</button>
    <button data-testid="retweet">5</button>
    <button data-testid="unlike">12</button>
  </article>
</div>`;

describe('parse de x.com', () => {
  beforeEach(() => {
    document.body.innerHTML = ARTICLE;
  });

  it('separa el tweet citado del principal', () => {
    const t = load().parse(document.querySelector(SELECTORS.tweet)!)!;
    expect(t.id).toBe('111');
    expect(t.handle).toBe('lu');
    expect(t.name).toBe('Lu');
    expect(t.text).toBe('mirá esto');
    expect(t.media).toEqual(['https://pbs.twimg.com/media/AAA?format=jpg&name=medium']);
    expect(t.avatar).toContain('/1/');
    expect(t.quoted).toMatchObject({
      id: '222',
      handle: 'sol',
      text: 'el tweet citado',
      media: ['https://pbs.twimg.com/media/BBB?format=jpg&name=medium'],
    });
  });

  it('like y retweet con selectores exactos', () => {
    const t = load().parse(document.querySelector(SELECTORS.tweet)!)!;
    expect(t.liked).toBe(true);
    expect(t.retweeted).toBe(false);
    expect(t.likes).toBe('12');
    expect(t.retweets).toBe('5');
    expect(document.querySelectorAll(SELECTORS.like)).toHaveLength(0);
  });

  it('encuentra el tweet por id sin confundirlo con el citado', () => {
    const api = load();
    expect(api.focal('111')).not.toBeNull();
    expect(api.focal('222')).toBeNull();
  });

  it('marca fotos sin cargar para leerlas después', () => {
    document.querySelector('[data-testid="tweetPhoto"] img')!.removeAttribute('src');
    expect(load().pendingMedia(document.querySelector(SELECTORS.tweet)!)).toBe(true);
  });

  it('descarta publicidad', () => {
    document.querySelector(SELECTORS.cell)!.insertAdjacentHTML('beforeend', '<div data-testid="placementTracking"></div>');
    expect(load().parse(document.querySelector(SELECTORS.tweet)!)).toBeNull();
  });

  it('lee la cuenta de la sesión del estado inicial de la página', () => {
    (window as any).__INITIAL_STATE__ = {
      session: { user_id: '9' },
      entities: { users: { entities: { '9': { screen_name: 'remilda', name: 'Remi', profile_image_url_https: 'x' } } } },
    };
    expect(load().whoAmI()).toMatchObject({ handle: 'remilda', name: 'Remi' });
    delete (window as any).__INITIAL_STATE__;
  });
});

describe('link para compartir un tweet', () => {
  const { cleanTweetUrl } = jest.requireActual('../brainrot/x/timeline') as typeof import('../brainrot/x/timeline');
  it('sin parámetros de seguimiento', () => {
    expect(cleanTweetUrl('FatherPhi', '1850000000000000001')).toBe('https://x.com/FatherPhi/status/1850000000000000001');
    expect(cleanTweetUrl('@FatherPhi', '123')).toBe('https://x.com/FatherPhi/status/123');
  });
});
