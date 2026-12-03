import { FRAME_RING_EVENT } from '@visor/shared/frame/frame-camera';
import type { FrameRing } from '@visor/shared/frame/frame-camera';

const encoder = new TextEncoder();

const event = (name: string, data: unknown) =>
  encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);

const FAKE_ANSWER =
  'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nm=video 9 UDP/TLS/RTP/SAVPF 100\r\na=rtpmap:100 H264/90000\r\na=rtcp-fb:100 transport-cc\r\n';

type Session = { id: string; camera: string; closed: boolean; candidates: number };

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
    handle: async (request: Request, route: string): Promise<Response | undefined> => {
      if (!route.startsWith('/camera/')) return undefined;

      const parts = route.split('/').filter(Boolean);
      const session = parts[1] === 'sessions' ? find(parts[2]) : undefined;

      if (parts[2] === 'config' && request.method === 'GET') {
        return Response.json({ iceServers: [{ urls: ['stun:127.0.0.1:3478'] }] });
      }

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

export const ringEvent = (ring: FrameRing) => event(FRAME_RING_EVENT, ring);
