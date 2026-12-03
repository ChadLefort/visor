import { getLogger } from '@logtape/logtape';
import {
  FrameCameraCandidateSchema,
  FrameCameraConfigSchema,
} from '@visor/shared/frame/frame-camera';
import type {
  FrameCameraCandidate,
  FrameCameraConfig,
  FrameCameraEvent,
} from '@visor/shared/frame/frame-camera';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import type { HomeAssistantLive } from './live';
import { text } from './socket';
import type { HomeSocket } from './socket';

const logger = getLogger(['visor', 'home-assistant', 'camera']);

const READY_MS = 10_000;
const QUEUED_CANDIDATES = 32;
const MESSAGE_LENGTH = 300;

export type HomeCameraOffer = {
  candidate: (candidate: FrameCameraCandidate) => Promise<void>;
  close: () => void;
};

const unavailable = (message: string) => new WorkflowControlError('unavailable', message);

const clip = (value: string) => value.slice(0, MESSAGE_LENGTH);

const refused = (what: string) => (error: unknown) => {
  throw unavailable(
    clip(
      `Home Assistant couldn't ${what}: ${error instanceof Error ? error.message : 'no answer'}`,
    ),
  );
};

type Phase = 'waiting' | 'working' | 'held' | 'over';

/**
 * Runs `work` on Home Assistant's live connection once its states are in, keeping the connection
 * open until the returned `release`. When that connection ends first, `ended` runs. A later
 * connection never runs `work` again: what it set up went with the old one.
 */
const holdConnection = <T>(
  live: HomeAssistantLive,
  work: (socket: HomeSocket) => Promise<T>,
  ended: () => void = () => {},
) =>
  new Promise<{ value: T; release: () => void }>((resolve, reject) => {
    const free = live.retain();
    let phase = 'waiting' as Phase;

    const release = () => {
      if (phase === 'over') return;

      const held = phase === 'held';

      phase = 'over';
      clearTimeout(timer);
      detach();
      free();

      if (held) ended();
    };

    const timer = setTimeout(() => {
      if (phase !== 'waiting') return;

      release();
      reject(unavailable('Home Assistant is not connected.'));
    }, READY_MS);

    const detach = live.attach(async (socket) => {
      if (phase !== 'waiting') return () => {};

      phase = 'working';

      try {
        const value = await work(socket);

        phase = 'held';
        resolve({ value, release });

        return release;
      } catch (error) {
        release();
        reject(error);

        return () => {};
      }
    });
  });

const ClientConfigSchema = z.catch(
  z.object({
    configuration: z.catch(z.object({ iceServers: z.optional(z.unknown()) }), {}),
    dataChannel: z.catch(z.optional(z.string()), undefined),
  }),
  { configuration: {} },
);

const readConfig = (value: unknown): FrameCameraConfig => {
  const { configuration, dataChannel } = z.parse(ClientConfigSchema, value);

  const parsed = z.safeParse(FrameCameraConfigSchema, {
    iceServers: configuration.iceServers ?? [],
    ...(dataChannel ? { dataChannel } : {}),
  });

  if (!parsed.success) throw unavailable('Home Assistant sent a camera setup Visor cannot read.');

  return parsed.data;
};

type Signal = { session: string } | FrameCameraEvent;

const readSignal = (event: Record<string, unknown>): Signal | undefined => {
  switch (event.type) {
    case 'session': {
      const session = text(event.session_id);

      return session ? { session } : undefined;
    }
    case 'answer': {
      const answer = text(event.answer);

      return answer ? { event: 'answer', data: { answer } } : undefined;
    }
    case 'candidate': {
      const parsed = z.safeParse(FrameCameraCandidateSchema, event.candidate);

      return parsed.success ? { event: 'candidate', data: parsed.data } : undefined;
    }
    case 'error':
      return {
        event: 'error',
        data: {
          code: (text(event.code) ?? 'error').slice(0, 100),
          message: clip(text(event.message) ?? 'The camera refused the stream.'),
        },
      };
    default:
      return undefined;
  }
};

// Home Assistant reads a candidate as RTCIceCandidateInit, which leaves out what isn't known.
const candidateInit = (candidate: FrameCameraCandidate) => ({
  candidate: candidate.candidate,
  ...(candidate.sdpMid === null || candidate.sdpMid === undefined
    ? {}
    : { sdpMid: candidate.sdpMid }),
  ...(candidate.sdpMLineIndex === null || candidate.sdpMLineIndex === undefined
    ? {}
    : { sdpMLineIndex: candidate.sdpMLineIndex }),
  ...(candidate.usernameFragment === null || candidate.usernameFragment === undefined
    ? {}
    : { usernameFragment: candidate.usernameFragment }),
});

const createCandidates = (entity: string) => {
  let socket: HomeSocket | undefined;
  let session: string | undefined;
  let queued: FrameCameraCandidate[] = [];

  const send = (to: HomeSocket, name: string, candidate: FrameCameraCandidate) =>
    to
      .command({
        type: 'camera/webrtc/candidate',
        entity_id: entity,
        session_id: name,
        candidate: candidateInit(candidate),
      })
      .then(() => {}, refused('take the frame’s network address'));

  return {
    connect: (next: HomeSocket) => {
      socket = next;
    },
    named: (name: string) => {
      session = name;

      if (!socket) return;

      for (const candidate of queued.splice(0)) {
        send(socket, name, candidate).catch((error: unknown) => {
          logger.debug('Home Assistant refused a queued camera candidate: {error}', { error });
        });
      }
    },
    add: async (candidate: FrameCameraCandidate) => {
      // The last, empty candidate only says gathering ended; Home Assistant's frontend skips it too.
      if (!candidate.candidate) return;

      if (socket && session) return send(socket, session, candidate);

      if (queued.length < QUEUED_CANDIDATES) queued = [...queued, candidate];
    },
  };
};

/** Goes over Home Assistant's live websocket so its token stays with Visor. */
export const createHomeCamera = ({ live }: { live: HomeAssistantLive }) => ({
  config: async (entity: string) => {
    const { value, release } = await holdConnection(live, (socket) =>
      socket
        .command({ type: 'camera/webrtc/get_client_config', entity_id: entity })
        .catch(refused('set up the camera')),
    );

    release();

    return readConfig(value);
  },
  offer: async (
    entity: string,
    sdp: string,
    listener: (event: FrameCameraEvent) => void,
  ): Promise<HomeCameraOffer> => {
    const candidates = createCandidates(entity);
    let closing = false;

    const { value: unsubscribe, release } = await holdConnection(
      live,
      (socket) => {
        candidates.connect(socket);

        return socket
          .subscribe({ type: 'camera/webrtc/offer', entity_id: entity, offer: sdp }, (event) => {
            const signal = readSignal(event);

            if (!signal || closing) return;

            if ('session' in signal) candidates.named(signal.session);
            else listener(signal);
          })
          .catch(refused('start the camera'));
      },
      () => {
        if (!closing) listener({ event: 'closed', data: { reason: 'home-assistant' } });
      },
    );

    return {
      candidate: candidates.add,
      close: () => {
        if (closing) return;

        closing = true;
        unsubscribe();
        release();
      },
    };
  },
});
