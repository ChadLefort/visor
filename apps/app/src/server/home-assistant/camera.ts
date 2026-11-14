import { getLogger } from '@logtape/logtape';
import {
  type FrameCameraCandidate,
  FrameCameraCandidateSchema,
  type FrameCameraConfig,
  FrameCameraConfigSchema,
  type FrameCameraEvent,
} from '@visor/shared/frame-camera';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import type { HomeAssistantLive } from './live';
import { type HomeSocket, record, text } from './socket';

const logger = getLogger(['visor', 'home-assistant', 'camera']);

/** How long a camera request waits for Home Assistant's connection and its first states. */
const READY_MS = 10_000;
/** Candidates kept while Home Assistant hasn't named the session yet. */
const QUEUED_CANDIDATES = 32;
const MESSAGE_LENGTH = 300;

/** One WebRTC session with a camera, as Home Assistant's `camera/webrtc/offer` started it. */
export type HomeCameraOffer = {
  /** Hands Home Assistant one of the frame's ICE candidates, once it has named the session. */
  candidate: (candidate: FrameCameraCandidate) => Promise<void>;
  /** Ends the session; Home Assistant closes it when the subscription ends. */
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

/** The client configuration's ICE servers and data channel, checked. */
const readConfig = (value: unknown): FrameCameraConfig => {
  const config = record(value);
  const dataChannel = text(config.dataChannel);

  const parsed = z.safeParse(FrameCameraConfigSchema, {
    iceServers: record(config.configuration).iceServers ?? [],
    ...(dataChannel ? { dataChannel } : {}),
  });

  if (!parsed.success) throw unavailable('Home Assistant sent a camera setup Visor cannot read.');

  return parsed.data;
};

type Signal = { session: string } | FrameCameraEvent;

/** One event of an offer's subscription: the session's name, or what the frame hears. */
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
      const parsed = z.safeParse(FrameCameraCandidateSchema, record(event.candidate));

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
  ...(candidate.sdpMid == null ? {} : { sdpMid: candidate.sdpMid }),
  ...(candidate.sdpMLineIndex == null ? {} : { sdpMLineIndex: candidate.sdpMLineIndex }),
  ...(candidate.usernameFragment == null ? {} : { usernameFragment: candidate.usernameFragment }),
});

// The frame's candidates for one session, held until Home Assistant names it.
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

      for (const candidate of queued.splice(0))
        send(socket, name, candidate).catch((error: unknown) => {
          logger.debug('Home Assistant refused a queued camera candidate: {error}', { error });
        });
    },
    add: async (candidate: FrameCameraCandidate) => {
      // The last, empty candidate only says gathering ended; Home Assistant's frontend skips it too.
      if (!candidate.candidate) return;

      if (socket && session) return send(socket, session, candidate);

      if (queued.length < QUEUED_CANDIDATES) queued = [...queued, candidate];
    },
  };
};

/**
 * Home Assistant's WebRTC camera API over its live websocket, so its token stays with Visor:
 * `camera/webrtc/get_client_config`, the `camera/webrtc/offer` subscription, and
 * `camera/webrtc/candidate`. The video goes from the camera to whoever made the offer.
 */
export const createHomeCamera = ({ live }: { live: HomeAssistantLive }) => ({
  /** The ICE servers, and the data channel the camera wants opened. */
  config: async (entity: string) => {
    const { value, release } = await holdConnection(live, (socket) =>
      socket
        .command({ type: 'camera/webrtc/get_client_config', entity_id: entity })
        .catch(refused('set up the camera')),
    );

    release();

    return readConfig(value);
  },
  /**
   * Starts a session with `sdp`, the frame's offer. `listener` hears the answer, the camera's
   * candidates and errors, and `closed` if Home Assistant's connection ends first.
   */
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

export type HomeCamera = ReturnType<typeof createHomeCamera>;
