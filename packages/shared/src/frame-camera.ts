import * as z from 'zod/mini';

/**
 * A frame's live camera view. Visor relays WebRTC setup between the frame and Home Assistant's
 * websocket camera API, so Home Assistant's token never leaves Visor; the video itself goes
 * straight from the camera (or go2rtc) to the frame.
 *
 * Under `FRAME_API_PATH`, behind the frame's cookie:
 * - `GET /camera/:entity/config`: the ICE servers, as `FrameCameraConfig`;
 * - `POST /camera/:entity/sessions` with `FrameCameraOffer`: starts a session, `FrameCameraStarted`;
 * - `GET /camera/sessions/:session/events`: server-sent `answer`, `candidate`, `error` and `closed`
 *   (`FrameCameraEvents`), from the start of the session; dropping it ends the session;
 * - `POST /camera/sessions/:session/candidates` with `FrameCameraCandidate`;
 * - `DELETE /camera/sessions/:session`;
 * - `GET /camera/:entity/today`: today's rings and motion, as `FrameCameraToday`;
 * - `POST /camera/:entity/settings` with `FrameCameraChange`: its doorbell's takeover settings.
 */

export const FRAME_CAMERA_LIMITS = {
  /** A session ends this long after it started, whatever the frame does. */
  sessionMs: 10 * 60_000,
  /** A session whose events no one has followed by now ends. */
  followMs: 15_000,
  /** Sessions one frame may hold at once; another ends the oldest. */
  perFrame: 2,
  sdp: 32 * 1024,
  candidate: 1024,
  iceServers: 8,
} as const;

export const FRAME_CAMERA_ENTITY_MAX = 200;
export const FRAME_CAMERA_ENTITY_PATTERN = /^camera\.[a-z0-9_]+$/;

/** A Home Assistant camera entity id, such as `camera.front_gate_doorbell`. */
export const FrameCameraEntitySchema = z
  .string()
  .check(z.maxLength(FRAME_CAMERA_ENTITY_MAX), z.regex(FRAME_CAMERA_ENTITY_PATTERN));

export const FrameCameraSessionIdSchema = z.uuid();

const short = z.string().check(z.maxLength(1024));

export const FrameIceServerSchema = z.object({
  urls: z.union([short, z.array(short).check(z.maxLength(8))]),
  username: z.optional(short),
  credential: z.optional(short),
});

/** What a frame needs before its offer: the ICE servers, and a data channel some cameras want. */
export const FrameCameraConfigSchema = z.object({
  iceServers: z.array(FrameIceServerSchema).check(z.maxLength(FRAME_CAMERA_LIMITS.iceServers)),
  /** Nest cameras answer only an offer that opens a data channel by this name. */
  dataChannel: z.optional(z.string().check(z.maxLength(100))),
});

export const FrameCameraOfferSchema = z.object({
  offer: z.string().check(z.minLength(1), z.maxLength(FRAME_CAMERA_LIMITS.sdp)),
});

export const FrameCameraStartedSchema = z.object({ session: FrameCameraSessionIdSchema });

/** An ICE candidate the way `RTCIceCandidate.toJSON()` writes it, both directions. */
export const FrameCameraCandidateSchema = z.object({
  candidate: z.string().check(z.maxLength(FRAME_CAMERA_LIMITS.candidate)),
  sdpMid: z.optional(z.nullable(z.string().check(z.maxLength(64)))),
  sdpMLineIndex: z.optional(z.nullable(z.int().check(z.minimum(0), z.maximum(255)))),
  usernameFragment: z.optional(z.nullable(z.string().check(z.maxLength(256)))),
});

export const FrameCameraErrorSchema = z.object({
  code: z.string().check(z.maxLength(100)),
  message: z.string().check(z.maxLength(500)),
});

/** Why a session ended. */
export const FrameCameraClosedSchema = z.object({
  reason: z.enum(['closed', 'expired', 'replaced', 'unfollowed', 'home-assistant']),
});

/** The session's events, by event name. */
export const FrameCameraEvents = {
  answer: z.object({ answer: z.string().check(z.maxLength(FRAME_CAMERA_LIMITS.sdp)) }),
  candidate: FrameCameraCandidateSchema,
  error: FrameCameraErrorSchema,
  closed: FrameCameraClosedSchema,
} as const;

export type FrameIceServer = z.infer<typeof FrameIceServerSchema>;

export type FrameCameraConfig = z.infer<typeof FrameCameraConfigSchema>;

export type FrameCameraOffer = z.infer<typeof FrameCameraOfferSchema>;

export type FrameCameraStarted = z.infer<typeof FrameCameraStartedSchema>;

export type FrameCameraCandidate = z.infer<typeof FrameCameraCandidateSchema>;

export type FrameCameraError = z.infer<typeof FrameCameraErrorSchema>;

export type FrameCameraClosed = z.infer<typeof FrameCameraClosedSchema>;

export type FrameCameraEventName = keyof typeof FrameCameraEvents;

/** One session event, named. */
export type FrameCameraEvent = {
  [K in FrameCameraEventName]: { event: K; data: z.infer<(typeof FrameCameraEvents)[K]> };
}[FrameCameraEventName];

const instant = z.string().check(z.maxLength(40));

/** A camera the layout's camera cards name, and when its doorbell last rang and it last saw motion. */
export const FrameCameraInfoSchema = z.object({
  id: FrameCameraEntitySchema,
  /** Home Assistant's name; a card's own title comes first. */
  name: z.string().check(z.maxLength(200)),
  /** Home Assistant's area for it: the camera's own, else its device's, as for other entities. */
  area: z.optional(z.string().check(z.minLength(1), z.maxLength(200))),
  ring: z.optional(instant),
  motion: z.optional(instant),
  /** Until when its doorbell stays quiet: it rings no frame before then. */
  quiet: z.optional(instant),
});

/** The `cameras` stream section: every camera a camera card names. */
export const FrameCamerasSchema = z.array(FrameCameraInfoSchema).check(z.maxLength(16));

/** Visor's stream sends this as a `ring` event when a camera card's doorbell rings, never again. */
export const FRAME_RING_EVENT = 'ring';

/**
 * A doorbell ringing: the camera, and when Home Assistant heard it. Sent only to frames connected
 * when it rang, at most once every 30 seconds for a camera.
 */
export const FrameRingSchema = z.object({ camera: FrameCameraEntitySchema, at: instant });

export type FrameCameraInfo = z.infer<typeof FrameCameraInfoSchema>;

export type FrameCameras = z.infer<typeof FrameCamerasSchema>;

export type FrameRing = z.infer<typeof FrameRingSchema>;

/** How long Quiet rings keeps a doorbell from ringing the frames. */
export const FRAME_QUIET_MS = 60 * 60_000;

/** Today's rings and motion of a camera, newest first, from Home Assistant's history. */
export const FrameCameraTodaySchema = z.object({
  events: z
    .array(z.object({ kind: z.enum(['ring', 'motion']), at: instant }))
    .check(z.maxLength(50)),
});

/**
 * A camera view's change to its doorbell: `ring` fills the frame when it rings (on every card of
 * that camera, as Settings, Frame saves it), and `quiet` keeps it from ringing for an hour, or ends
 * that.
 */
export const FrameCameraChangeSchema = z.strictObject({
  ring: z.optional(z.boolean()),
  quiet: z.optional(z.boolean()),
});

export type FrameCameraToday = z.infer<typeof FrameCameraTodaySchema>;

export type FrameCameraChange = z.infer<typeof FrameCameraChangeSchema>;
