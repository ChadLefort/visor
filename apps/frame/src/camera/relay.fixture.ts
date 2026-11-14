import { FRAME_RING_EVENT, type FrameRing } from '@visor/shared/frame-camera';

const encoder = new TextEncoder();

const event = (name: string, data: unknown) =>
  encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);

// H.264 alone, as Nest answers.
export const FAKE_ANSWER =
  'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nm=video 9 UDP/TLS/RTP/SAVPF 100\r\na=rtpmap:100 H264/90000\r\na=rtcp-fb:100 transport-cc\r\n';

type Session = { id: string; camera: string; closed: boolean; candidates: number };

/**
 * Visor's camera relay for the frame's browser tests: ICE servers, sessions answered at once with
 * `FAKE_ANSWER`, the page's candidates counted, and DELETE remembered. No Home Assistant, no
 * WebRTC: the page's peer is the browser test's fake.
 */
export const createFakeRelay = () => {
  const sessions: Session[] = [];

  const events = () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(event('answer', { answer: FAKE_ANSWER }));
        },
      }),
      { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } },
    );

  const find = (id: string | undefined) => sessions.find((session) => session.id === id);

  return {
    sessions,
    /** Answers a `/camera/...` route, or undefined for any other. */
    handle: async (request: Request, route: string): Promise<Response | undefined> => {
      if (!route.startsWith('/camera/')) return undefined;

      // `/camera/<entity>/config`, `/camera/<entity>/sessions`, `/camera/sessions/<id>[/...]`.
      const parts = route.split('/').filter(Boolean);
      const session = parts[1] === 'sessions' ? find(parts[2]) : undefined;

      if (parts[2] === 'config' && request.method === 'GET')
        return Response.json({ iceServers: [{ urls: ['stun:127.0.0.1:3478'] }] });

      if (parts[2] === 'sessions' && request.method === 'POST' && parts[1]) {
        const created = { id: crypto.randomUUID(), camera: parts[1], closed: false, candidates: 0 };

        sessions.push(created);

        return Response.json({ session: created.id });
      }

      if (!session || session.closed) return Response.json({ error: 'Ended' }, { status: 404 });

      if (parts[3] === 'events') return events();

      if (parts[3] === 'candidates') {
        session.candidates++;

        return Response.json({ ok: true });
      }

      if (request.method === 'DELETE') {
        session.closed = true;

        return Response.json({ ok: true });
      }

      return Response.json({ error: 'Not found' }, { status: 404 });
    },
  };
};

/** A doorbell press as Visor's stream sends it, for `startFrameServer`'s `ring`. */
export const ringEvent = (ring: FrameRing) => event(FRAME_RING_EVENT, ring);
