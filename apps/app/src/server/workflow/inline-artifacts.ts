import { INLINE_ARTIFACT } from '@visor/shared/chats/artifacts';

export type ArtifactReach = {
  code: string;
  media: string;
  connect: string;
  frames: string;
  sandbox: string;
};

const EMBEDDED = 'data: blob:';

// oxlint-disable-next-line visor/comments -- who can publish on each CDN
// cdnjs reviews the libraries it hosts. On jsdelivr or unpkg anyone can publish a file.
export const INLINE_LIBRARIES = 'https://cdnjs.cloudflare.com';

// oxlint-disable-next-line visor/comments -- why an inline page gets less than an opened one
// An inline page runs without being opened, so like a picture in a reply it can't reach a server its
// author picked.
export const INLINE_REACH: ArtifactReach = {
  code: `${INLINE_LIBRARIES} ${EMBEDDED}`,
  media: EMBEDDED,
  connect: EMBEDDED,
  frames: "'none'",
  sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
};

// oxlint-disable-next-line visor/comments -- how the HTML parser and browsers treat what comes first
// First in the page, so it runs before the page's scripts can take its names or fail to load, and no
// later markup can swallow it. The parser skips the page's own doctype after this one. A content security
// policy has no working rule against WebRTC, which reaches any server, so that goes before a script can
// use it.
//
// The app sizes the page's window to the height posted here. Two pages would never settle on one: a page
// of 100vh plus a margin grows with every answer, so growing by exactly what the window just grew isn't
// reported. And what floats out of the page's own box only shows while the window is too short for it, so
// its reach is kept until the page itself changes.
//
// A frame can't leave its page, so a link out of it opens a window. A base element would do that to
// links within the page too.
const FIRST = `<!doctype html>
<style>html { height: auto !important; overflow: auto hidden !important; }</style>
<script>
(() => {
  const { parent: app, URL, Element, location } = window;
  const page = document.documentElement;
  const windowHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight').get.bind(window);
  const tell = (report) => app.postMessage({ ${INLINE_ARTIFACT.message}: report }, '*');
  let sent = {}, seen, spill, reach, due, finger;

  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
    Object.defineProperty(window, name, { value: undefined });
  }

  const report = () => {
    if (!document.body) return;
    const { clientHeight, clientWidth, scrollHeight, scrollWidth } = page;
    const laid = Math.ceil(page.getBoundingClientRect().height);
    if (scrollHeight > clientHeight) reach = { laid, clientWidth, scrollHeight };
    else if (reach?.laid !== laid || reach.clientWidth !== clientWidth) reach = undefined;
    const tall = windowHeight();
    const height = Math.max(laid, reach?.scrollHeight ?? 0) + tall - clientHeight;
    const wide = scrollWidth > clientWidth;
    const over = height - tall;
    const echo = tall !== seen && over === spill;
    const same = height === sent.height && wide === sent.wide;
    sent = { height, wide };
    seen = tall;
    spill = over;
    if (height > 0 && !same && !echo) tell(sent);
  };

  const later = () => {
    due ??= requestAnimationFrame(() => {
      due = undefined;
      report();
    });
  };

  new ResizeObserver(report).observe(page);
  new MutationObserver(later).observe(page, {
    attributes: true, characterData: true, childList: true, subtree: true,
  });
  addEventListener('resize', report);
  addEventListener('load', later, true);

  const passive = { passive: true };
  addEventListener('wheel', ({ deltaX, deltaY, ctrlKey }) => {
    if (!ctrlKey && -deltaY > Math.abs(deltaX)) tell({ back: -deltaY });
  }, passive);
  addEventListener('touchstart', ({ touches }) => { finger = touches[0]; }, passive);
  addEventListener('touchmove', ({ touches }) => {
    const back = touches[0].screenY - finger.screenY;
    if (back > Math.abs(touches[0].screenX - finger.screenX)) tell({ back });
  }, passive);
  addEventListener('scroll', () => { if (page.scrollTop) page.scrollTop = 0; });
  addEventListener('click', (event) => {
    const link = event.composedPath().find((at) => at instanceof Element && at.matches('a, area') && at.href);
    const url = link && URL.parse(link.href.baseVal ?? link.href, document.baseURI);
    if (!/^https?:$/.test(url?.protocol) || url.href.split('#')[0] === location.href.split('#')[0]) return;
    link.setAttribute('target', '_blank');
  }, true);
  addEventListener('keydown', ({ key, defaultPrevented }) => {
    if (key === 'Escape' && !defaultPrevented) tell({ leave: true });
  });
})();
</script>
`;

// oxlint-disable-next-line visor/comments -- which viewport tag browsers follow
// A page's own viewport comes before this, and the last one counts.
const LAST =
  '\n<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">';

export const inlinePage = (html: string) => `${FIRST}${html}${LAST}`;

export const inlineImage = (title: string, svg: string) =>
  `<style>body{margin:0}img{display:block;max-width:100%;max-height:${INLINE_ARTIFACT.maxHeight}px;height:auto;margin:auto}</style>
<img alt="${Bun.escapeHTML(title)}" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">`;
