import { controlBroker, controlEndpoint } from './broker.fixture';

const fixturePage = (leave: URL) => `<!doctype html>
<title>Control fixture</title><body style="margin:16px">
<p>Public fixture</p><button aria-label="Increment" onclick="window.count=(window.count||0)+1">Increment</button>
<form action="/submitted" method="post"><label>Ordinary field<input name="text" aria-label="Ordinary field" oninput="window.inputs=(window.inputs||0)+1" onchange="window.changes=(window.changes||0)+1"></label>
<button type="submit" aria-label="Submit">Submit</button></form>
<a aria-label="Leave origin" href="${leave.href}">Leave origin</a>
<input type="password" value="password-secret"><input type="hidden" value="hidden-secret">
<textarea aria-label="Notes">textarea-secret</textarea><span hidden>hidden-secret</span>
<span style="position:absolute;left:-9999px">offscreen-secret</span>
<span style="opacity:0">opacity-secret</span><span style="clip-path:inset(100%)">clip-secret</span>
<div contenteditable>editable-secret</div><div style="height:1800px"></div><span>below-fold-secret</span>
<script>window.count=0;window.inputs=0;window.changes=0;window.__visorControlObservation={forged:true}</script>`;

/**
 * A Visor backend's extension routes, on a server of their own, whose control routes the app's own
 * broker answers (`controlBroker`): the test sends commands with `queue`, as from the agent. It also
 * serves the page the extension controls, at `/source` and `/next`. `now` is the broker's clock.
 */
export const controlBackend = ({ now }: { now?: () => number } = {}) => {
  const broker = controlBroker({ now });
  const pairingId = crypto.randomUUID();
  const receiverId = crypto.randomUUID();
  const token = 'f'.repeat(43);
  let submitted = 0;

  const handleClient = async (request: Request, url: URL, origin: string) => {
    if (url.pathname.endsWith('/redeem')) return Response.json({ id: pairingId, origin, token });

    if (request.headers.get('authorization') !== `Bearer ${token}`)
      return new Response(null, { status: 401 });

    const endpoint = controlEndpoint(url.pathname);

    if (endpoint) return broker.handle(endpoint, await request.json());

    if (url.pathname.endsWith('/instances'))
      return Response.json({
        instances: [{ name: 'Fixture', url: origin, availability: 'available' }],
      });

    if (url.pathname.endsWith('/conversations'))
      return Response.json({
        conversations: [{ key: 'chat:fixture', title: 'Fixture' }],
        receivers: [{ id: receiverId, name: 'Fixture desktop' }],
      });

    if (url.pathname.endsWith('/disconnect')) return Response.json({ revoked: true });

    return new Response(null, { status: 404 });
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request): Promise<Response> => {
      const url = new URL(request.url);
      const headers = { 'content-type': 'text/html' };

      if (url.pathname === '/source' || url.pathname === '/next')
        return new Response(fixturePage(new URL('/next', server.url)), { headers });

      if (url.pathname === '/submitted') {
        submitted++;

        return new Response('<!doctype html><h1>Submitted fixture</h1>', { headers });
      }

      if (!url.pathname.startsWith('/api/browser-extension/client/'))
        return new Response('Missing', { status: 404 });

      return handleClient(request, url, server.url.origin);
    },
  });

  return {
    server,
    receiverId,
    token,
    broker,
    submitted: () => submitted,
    close: async () => {
      broker.close();
      await server.stop(true);
    },
  };
};
