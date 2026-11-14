import { FRAME_PAGE_PATH } from '@visor/shared/frame';
import {
  type FrameCameraCandidate,
  type FrameCameraClosed,
  FrameCameraEntitySchema,
  type FrameCameraEvent,
  type FrameCameraEventName,
  FrameCameraEvents,
} from '@visor/shared/frame-camera';

/** Where a camera's view lives: `/frame/camera/<entity>`. */
export const CAMERA_PAGE_PATH = `${FRAME_PAGE_PATH}camera/`;

/** The camera a `/frame/camera/<entity>` path names, if it names one. */
export const cameraFromPath = (path: string) => {
  if (!path.startsWith(CAMERA_PAGE_PATH)) return undefined;

  let entity: string;

  try {
    entity = decodeURIComponent(path.slice(CAMERA_PAGE_PATH.length));
  } catch {
    return undefined;
  }

  return FrameCameraEntitySchema.safeParse(entity).success ? entity : undefined;
};

export type CameraPhase = 'starting' | 'answering' | 'connecting' | 'playing' | 'failed' | 'closed';

export type CameraState = {
  phase: CameraPhase;
  /** Visor's name for the session, once it started one. */
  session?: string;
  /** The page's own candidates, gathered before Visor named the session. */
  queued: FrameCameraCandidate[];
  /** The peer connection's `connectionState`. */
  connection: string;
  error?: string;
};

export type CameraAction =
  | { type: 'started'; session: string }
  | { type: 'local-candidate'; candidate: FrameCameraCandidate }
  | { type: 'answered' }
  | { type: 'connection'; state: string }
  | { type: 'failed'; message: string }
  | { type: 'closed'; reason: FrameCameraClosed['reason'] };

export const INITIAL_CAMERA: CameraState = { phase: 'starting', queued: [], connection: 'new' };

const QUEUED = 32;

const CLOSED: Record<FrameCameraClosed['reason'], string> = {
  closed: 'Closed.',
  expired: 'The view ends after 10 minutes.',
  replaced: 'Another view of this camera took over.',
  unfollowed: 'Visor stopped waiting for this view.',
  'home-assistant': 'Home Assistant went away.',
};

const over = (phase: CameraPhase) => phase === 'failed' || phase === 'closed';

/**
 * The page's signalling: the next state, and the page's candidates to send Visor now. Candidates
 * wait until Visor names the session; the empty one that ends gathering is never sent.
 */
export const signal = (
  state: CameraState,
  action: CameraAction,
): { state: CameraState; send: FrameCameraCandidate[] } => {
  if (over(state.phase)) return { state, send: [] };

  switch (action.type) {
    case 'started':
      return {
        state: { ...state, phase: 'answering', session: action.session, queued: [] },
        send: state.queued,
      };
    case 'local-candidate':
      if (!action.candidate.candidate) return { state, send: [] };

      if (state.session) return { state, send: [action.candidate] };

      return {
        state: { ...state, queued: [...state.queued, action.candidate].slice(0, QUEUED) },
        send: [],
      };
    case 'answered':
      return { state: { ...state, phase: 'connecting' }, send: [] };
    case 'connection': {
      const next = { ...state, connection: action.state };

      if (action.state === 'connected') return { state: { ...next, phase: 'playing' }, send: [] };

      if (action.state === 'failed')
        return {
          state: { ...next, phase: 'failed', error: 'The connection to the camera failed.' },
          send: [],
        };

      return { state: next, send: [] };
    }
    case 'failed':
      return { state: { ...state, phase: 'failed', error: action.message }, send: [] };
    case 'closed':
      return {
        state: {
          ...state,
          phase: 'closed',
          ...(action.reason === 'closed' ? {} : { error: CLOSED[action.reason] }),
        },
        send: [],
      };
  }
};

/** One of the session's events, checked; undefined when it isn't one. */
const isEventName = (name: string): name is FrameCameraEventName =>
  Object.hasOwn(FrameCameraEvents, name);

export const parseCameraEvent = (event: string, data: string): FrameCameraEvent | undefined => {
  if (!isEventName(event)) return undefined;

  let json: unknown;

  try {
    json = JSON.parse(data);
  } catch {
    return undefined;
  }

  const parsed = FrameCameraEvents[event].safeParse(json);

  // The schema is the one this event's name keys, so its data is that event's.
  return parsed.success ? ({ event, data: parsed.data } as FrameCameraEvent) : undefined;
};

/**
 * A camera's candidate as the browser takes it. Home Assistant may leave out both its media line
 * and index, which `RTCIceCandidate` refuses, so it gets the first line, as Home Assistant's
 * own player does.
 */
export const remoteCandidate = (candidate: FrameCameraCandidate): RTCIceCandidateInit => ({
  candidate: candidate.candidate,
  sdpMid: candidate.sdpMid ?? (candidate.sdpMLineIndex == null ? '0' : null),
  sdpMLineIndex: candidate.sdpMLineIndex ?? null,
  ...(candidate.usernameFragment ? { usernameFragment: candidate.usernameFragment } : {}),
});

/** A description's video section, from its `m=video` line up to the next section. */
const videoSection = (sdp: string) =>
  sdp.split(/^(?=m=)/m).find((section) => section.startsWith('m=video '));

/**
 * The camera's answer with the offer's VP8 named last among its video codecs, so the browser keeps
 * reporting on the video it receives.
 *
 * Nest answers with H.264 alone, and Chrome sends its reports (transport-cc, NACK) as the first
 * answered codec it could send back allows. A browser with no H.264 encoder, like the frame's
 * WebView, finds none and reports nothing, so Google takes every video packet for lost and all
 * but stops sending. Every Chrome encodes VP8, and the view only receives, so nothing uses it.
 */
export const keepVideoFeedback = (offer: string, answer: string) => {
  const video = videoSection(answer);
  const vp8 = /^a=rtpmap:(\d+) VP8\//im.exec(videoSection(offer) ?? '')?.[1];

  if (!video || !vp8) return answer;

  const eol = video.includes('\r\n') ? '\r\n' : '\n';
  const [media = '', ...rest] = video.trimEnd().split(eol);
  const payloads = media.split(' ').slice(3);
  const [first] = payloads;

  if (!first || payloads.includes(vp8)) return answer;

  // The feedback the answer gives its own first codec, once each: Nest repeats its lines.
  const feedback = new Set(
    rest
      .filter((line) => line.startsWith(`a=rtcp-fb:${first} `))
      .map((line) => line.slice(line.indexOf(' ') + 1)),
  );

  const named = [
    `${media} ${vp8}`,
    ...rest,
    `a=rtpmap:${vp8} VP8/90000`,
    ...Array.from(feedback, (kind) => `a=rtcp-fb:${vp8} ${kind}`),
  ];

  return answer.replace(video, () => `${named.join(eol)}${eol}`);
};

/**
 * Whether `play()` failed because the browser wants a touch first. A play interrupted by a new
 * source (`AbortError`) isn't that.
 */
export const playBlocked = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'name' in error &&
  error.name === 'NotAllowedError';

export type CameraStats = {
  width?: number;
  height?: number;
  framesDecoded?: number;
  fps?: number;
  /** The video codec, like `video/H264`. */
  codec?: string;
  /**
   * What decodes it, like `ExternalDecoder` (the device's) or `libvpx`. Newer Chrome reports it
   * only to a page that captures media, so a desktop browser leaves it out.
   */
  decoder?: string;
};

const number = (value: unknown) => (typeof value === 'number' ? value : undefined);
const string = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

/** What the overlay shows from `getStats()`: the received video's size, frames, codec and decoder. */
export const readStats = (stats: Iterable<Record<string, unknown>>): CameraStats => {
  const all = Array.from(stats);
  const video = all.find((stat) => stat.type === 'inbound-rtp' && stat.kind === 'video');

  if (!video) return {};

  const codec = all.find((stat) => stat.id === video.codecId);
  const result: CameraStats = {};
  const width = number(video.frameWidth);
  const height = number(video.frameHeight);
  const framesDecoded = number(video.framesDecoded);
  const fps = number(video.framesPerSecond);
  const mime = string(codec?.mimeType);
  const decoder = string(video.decoderImplementation);

  if (width !== undefined) result.width = width;

  if (height !== undefined) result.height = height;

  if (framesDecoded !== undefined) result.framesDecoded = framesDecoded;

  if (fps !== undefined) result.fps = fps;

  if (mime) result.codec = mime;

  if (decoder) result.decoder = decoder;

  return result;
};

/** What a view says failed, once its connection failed or ended; undefined while it's working. */
export const cameraError = (state: CameraState | undefined) =>
  state?.phase === 'failed' || state?.phase === 'closed'
    ? (state.error ?? 'The camera stopped.')
    : undefined;
