const rows = Array.from(
  { length: 400 },
  (_, index) =>
    `<article><h2>Chamber ${index + 1}</h2><p>${'Portals, lasers and a companion cube wait in this one. '.repeat(4)}</p><svg viewBox="0 0 40 40" width="40"><circle cx="20" cy="20" r="${8 + (index % 12)}" fill="hsl(${index * 7} 60% 50%)"/></svg></article>`,
);

const page = `<!doctype html><title>Test chambers</title><style>body{font:15px/1.5 system-ui;margin:2rem auto;max-width:60rem}article{border-bottom:1px solid #8884;padding:1rem 0}</style><h1>Test chambers</h1><script src="/ads/banner.js"></script>${rows.join('')}`;

// oxlint-disable-next-line visor/comments -- localhost and 127.0.0.1 are two origins on one server
// Asks for what its address names and says in its title what it was told. With `frame`, a page of
// another origin inside it does the asking.
const media = `<!doctype html><title>waiting</title><h1>A page that asks</h1><script>
const query = new URLSearchParams(location.search);
const tell = (text) => (parent === window ? (document.title = text) : parent.postMessage(text, '*'));
let stream;
const ask = async () => {
  tell('asking');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: query.has('microphone'), video: query.has('camera') });
    tell('got ' + stream.getTracks().map(({ kind }) => kind).sort().join(' and '));
  } catch (error) {
    tell(error.name);
  }
};
const stop = () => stream.getTracks().forEach((track) => track.stop());
if (query.has('frame')) {
  addEventListener('message', ({ data }) => (document.title = data));
  const frame = document.createElement('iframe');
  const inner = new URL(location.href);
  inner.hostname = 'localhost';
  inner.searchParams.delete('frame');
  frame.allow = 'microphone; camera';
  frame.src = inner.href;
  document.body.append(frame);
} else ask();
</script>`;

const html = (body: string) =>
  new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });

export const servePage = () =>
  Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: ({ url }) => {
      const { pathname } = new URL(url);

      if (pathname === '/') return html(page);

      return pathname === '/media'
        ? html(media)
        : new Response('window.banner = true;', { headers: { 'content-type': 'text/javascript' } });
    },
  });
