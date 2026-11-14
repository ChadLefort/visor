import { getLogger } from '@logtape/logtape';
import type { FrameLayout } from '@visor/shared/frame';
import {
  FRAME_CAMERA_LIMITS,
  type FrameCameraCandidate,
  type FrameCameraClosed,
  type FrameCameraConfig,
  type FrameCameraEvent,
} from '@visor/shared/frame-camera';
import type {
  FrameCameras as FrameCamerasSection,
  FrameCameraToday,
  FrameRing,
} from '@visor/shared/frame-camera';
import { tabCards } from '@visor/shared/frame-layout';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';

const logger = getLogger(['visor', 'frame', 'camera']);

type CameraOffer = {
  candidate: (candidate: FrameCameraCandidate) => Promise<void>;
  close: () => void;
};

/** Home Assistant's camera API (home-assistant/camera.ts). */
export type FrameCameraSource = {
  config: (entity: string) => Promise<FrameCameraConfig>;
  offer: (
    entity: string,
    sdp: string,
    listener: (event: FrameCameraEvent) => void,
  ) => Promise<CameraOffer>;
};

/** A camera card's camera, and whether its doorbell fills the frame when it rings. */
export type CameraCard = { entity: string; ring: boolean };

/** The camera cards' cameras, kept live (home-assistant/camera-events.ts). */
export type FrameCameraEventsSource = {
  snapshot: () => Promise<FrameCamerasSection>;
  subscribe: (listener: () => void) => () => void;
  onRing: (listener: (ring: FrameRing) => void) => () => void;
  /** A camera's rings and motion since `since`, newest first. */
  today: (camera: string, since: number) => Promise<FrameCameraToday>;
  /** Keeps a camera's doorbell from ringing for an hour, or ends that. */
  quiet: (camera: string, on: boolean) => void;
  /** The camera cards may have changed. */
  refresh: () => void;
  close: () => void;
};

/** Every camera card's camera, once each; a camera rings when any of its cards wants it to. */
export const cameraCards = (layout: FrameLayout): CameraCard[] => {
  const cards = new Map<string, boolean>();

  for (const tab of layout.tabs)
    for (const card of tabCards(tab))
      if (card.kind === 'camera' && card.entity)
        cards.set(card.entity, (cards.get(card.entity) ?? false) || card.ring !== false);

  return [...cards].map(([entity, ring]) => ({ entity, ring }));
};

/** Where a session's events go: the frame's event stream while it follows. */
export type FrameCameraSink = { send: (event: FrameCameraEvent) => void; end: () => void };

type Limits = { sessionMs: number; followMs: number; perFrame: number };

/** Runs `run` after `ms`, until the returned function cancels it. */
type Timer = (run: () => void, ms: number) => () => void;

const after: Timer = (run, ms) => {
  const timeout = setTimeout(run, ms);

  return () => clearTimeout(timeout);
};

export type FrameCamerasOptions = {
  source?: FrameCameraSource;
  /** Whether the frames may watch this camera. */
  allowed: (entity: string) => boolean | Promise<boolean>;
  limits?: Partial<Limits>;
  /** What times a session's limits, `setTimeout` unless a test runs them itself. */
  timer?: Timer;
};

type Reason = FrameCameraClosed['reason'];

/** Events kept for a session no one follows yet: an answer and a few dozen candidates. */
const BACKLOG = 64;

const unknownSession = () => new RequestError('not-found', 'That camera session has ended.');

/**
 * One frame's session: what it heard before anyone followed, who follows now, and Home Assistant's
 * side of it. It ends after `sessionMs`, or after `followMs` if nobody follows by then.
 */
const openSession = (
  device: string,
  { sessionMs, followMs }: Limits,
  timer: Timer,
  onEnd: (id: string) => void,
) => {
  const id = crypto.randomUUID();
  const backlog: FrameCameraEvent[] = [];
  let sink: FrameCameraSink | undefined;
  let offer: CameraOffer | undefined;
  let ended = false;

  const end = (reason: Reason) => {
    if (ended) return;

    ended = true;
    cancelExpiry();
    cancelUnfollowed();
    onEnd(id);
    offer?.close();
    sink?.send({ event: 'closed', data: { reason } });
    sink?.end();
    logger.debug('A frame camera session ended: {reason}.', { reason });
  };

  const cancelExpiry = timer(() => end('expired'), sessionMs);

  const cancelUnfollowed = timer(() => {
    if (!sink) end('unfollowed');
  }, followMs);

  return {
    id,
    device,
    ended: () => ended,
    end,
    /** Home Assistant's side, once it took the offer; closed at once if the session already ended. */
    connect: (next: CameraOffer) => {
      if (ended) next.close();
      else offer = next;
    },
    deliver: (event: FrameCameraEvent) => {
      if (event.event === 'closed') return end(event.data.reason);

      if (ended) return;

      if (sink) sink.send(event);
      else if (backlog.length < BACKLOG) backlog.push(event);
    },
    candidate: async (candidate: FrameCameraCandidate) => {
      if (!offer || ended) throw unknownSession();

      await offer.candidate(candidate);
    },
    /**
     * Sends what came so far and what comes next. The returned stop ends the session, since nobody
     * hears it any more; a second follower takes over without ending it.
     */
    follow: (next: FrameCameraSink) => {
      if (ended) {
        next.send({ event: 'closed', data: { reason: 'closed' } });
        next.end();

        return () => {};
      }

      const before = sink;

      sink = next;
      before?.end();

      for (const event of backlog.splice(0)) next.send(event);

      return () => {
        if (sink === next) end('closed');
      };
    },
  };
};

type Session = ReturnType<typeof openSession>;

/**
 * The frames' camera sessions: each a WebRTC setup relayed to Home Assistant for one frame, ended
 * when the frame closes it, stops following its events, or after `sessionMs` whatever happens.
 */
export const createFrameCameras = ({
  source,
  allowed,
  limits,
  timer = after,
}: FrameCamerasOptions) => {
  const settings: Limits = {
    sessionMs: FRAME_CAMERA_LIMITS.sessionMs,
    followMs: FRAME_CAMERA_LIMITS.followMs,
    perFrame: FRAME_CAMERA_LIMITS.perFrame,
    ...limits,
  };

  const sessions = new Map<string, Session>();

  // The frame's own session, or not found: a frame never reaches another's.
  const find = (device: string, id: string) => {
    const session = sessions.get(id);

    if (!session || session.device !== device) throw unknownSession();

    return session;
  };

  const check = async (entity: string) => {
    if (!source) throw new WorkflowControlError('unavailable', 'Connect Home Assistant first.');

    if (!(await allowed(entity)))
      throw new RequestError('not-found', 'That camera is not on the frame.');

    return source;
  };

  // A frame holds a couple of sessions at most; a new one ends its oldest.
  const makeRoom = (device: string) => {
    const own = [...sessions.values()].filter((session) => session.device === device);

    for (const session of own.slice(0, Math.max(0, own.length - settings.perFrame + 1)))
      session.end('replaced');
  };

  const endAll = (which: (session: Session) => boolean) => {
    for (const session of [...sessions.values()]) if (which(session)) session.end('closed');
  };

  return {
    config: async (entity: string) => (await check(entity)).config(entity),
    /** Starts a session with the frame's offer; its id is Visor's, not Home Assistant's. */
    start: async (device: string, entity: string, sdp: string) => {
      const camera = await check(entity);

      makeRoom(device);

      const session = openSession(device, settings, timer, (id) => sessions.delete(id));

      sessions.set(session.id, session);

      try {
        session.connect(await camera.offer(entity, sdp, session.deliver));
      } catch (error) {
        session.end('home-assistant');
        throw error;
      }

      // Closed while Home Assistant was answering.
      if (session.ended()) throw unknownSession();

      return session.id;
    },
    /** The frame's session to follow; throws not-found unless the frame holds it. */
    session: (device: string, id: string) => find(device, id),
    candidate: (device: string, id: string, candidate: FrameCameraCandidate) =>
      find(device, id).candidate(candidate),
    close: (device: string, id: string) => find(device, id).end('closed'),
    /** A revoked frame's sessions end with it. */
    closeDevice: (device: string) => endAll((session) => session.device === device),
    closeAll: () => endAll(() => true),
  };
};

export type FrameCameras = ReturnType<typeof createFrameCameras>;
