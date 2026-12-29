import { filledRoute } from '@visor/shared/api/route-path';
import type { RouteParts } from '@visor/shared/api/route-path';
import { ClockTimeSchema } from '@visor/shared/time/clock-time';
import * as z from 'zod/mini';

import { FRAME_ICON_NAMES } from '../icons/icon-names';
import { FrameCamerasSchema } from './camera';
import { ReplyBlockSchema } from './reply';
import { FrameAppSchema, FrameUpdateStatusSchema } from './update';

/**
 * The frame: a wall photo frame (Android 6, WebView 106, 1280 by 800) that shows photos while idle,
 * Visor's day and the home's controls when touched, and the mascot while a Home Assistant voice
 * satellite listens. Visor serves its page at `FRAME_PAGE_PATH` and everything it reads or does goes
 * through `FRAME_API_PATH`, behind a paired frame's cookie rather than the owner's session.
 */
export const FRAME_PAGE_PATH = '/frame/';
export const FRAME_API_PATH = '/api/frame';

export const FRAME_ROUTES = {
  pair: '/pair',
  stream: '/stream',
  showing: '/showing',
  brightness: '/brightness',
  photoSource: '/photo-source',
  photo: '/photos/:id',
  calendar: '/calendar/:view/:day',
  todo: '/todos/:id',
  need: '/needs/:id',
  chat: '/chats/:key',
  chatListen: '/chats/:key/listen',
  chatStop: '/chats/:key/stop',
  homeCall: '/home/call',
  sensorRange: '/home/history/:id/:days',
  mediaQueue: '/home/media-queue/:id',
  mediaArt: '/home/media-art/:id/:version',
  vacuumMap: '/home/vacuum-map/:id',
  vacuumUpkeep: '/home/vacuum-upkeep/:id',
  cameraToday: '/camera/:entity/today',
  cameraSettings: '/camera/:entity/settings',
  cameraConfig: '/camera/:entity/config',
  cameraSessions: '/camera/:entity/sessions',
  cameraSession: '/camera/sessions/:session',
  cameraEvents: '/camera/sessions/:session/events',
  cameraCandidates: '/camera/sessions/:session/candidates',
  update: '/update',
  updateApk: '/update/apk',
  authorities: '/authorities',
} as const;

export type FrameRoute = keyof typeof FRAME_ROUTES;

type FrameParts<R extends FrameRoute> = RouteParts<(typeof FRAME_ROUTES)[R]>;

export const framePath = <R extends FrameRoute>(
  route: R,
  ...[parts]: [FrameParts<R>] extends [never] ? [] : [Record<FrameParts<R>, string>]
) => `${FRAME_API_PATH}${filledRoute(FRAME_ROUTES[route], parts)}`;

export const FRAME_COOKIE = 'visor_frame';

export const FRAME_LIMITS = {
  devices: 8,
  deviceName: 60,
  // oxlint-disable-next-line visor/comments -- the values the frame reports
  /** What the frame says it shows: `idle`, `night`, `voice` or a tab's id. */
  showing: 40,
  pinned: 64,
  photos: 500,
  events: 12,
  todos: 12,
  needs: 12,
  working: 6,
  title: 200,
  notes: 1000,
  chatMessages: 30,
  chatText: 2000,
  setupMs: 10 * 60_000,
} as const;

export const FrameIconSchema = z.enum(FRAME_ICON_NAMES);

const text = z.string().check(z.maxLength(FRAME_LIMITS.title));
const id = z.string().check(z.minLength(1), z.maxLength(200));
const share = z.number().check(z.minimum(0), z.maximum(1));
const instant = z.string().check(z.maxLength(40));

export const FRAME_SETUP_VERSION = 2;

export const FRAME_SETUP = {
  urlMax: 200,
  fingerprint: /^[0-9a-f]{64}$/,
  code: { min: 16, max: 128 },
} as const;

/**
 * What the owner gives a frame once, from Settings, Frame: base64url JSON the kiosk APK takes as
 * `--es setup <code>`. The fingerprint pins Visor's LAN certificate, since Android 6 trusts neither
 * Let's Encrypt nor a self-signed certificate, and `ca` names the certificate authority the frame
 * fetches at `FRAME_ROUTES.authorities` and trusts from then on, so a renewed certificate needs no
 * new code.
 */
export const FrameSetupSchema = z.strictObject({
  v: z.literal(FRAME_SETUP_VERSION),
  /** Visor's LAN origin, by IP address: Android 6 resolves no `.local` names. */
  url: z.string().check(z.maxLength(FRAME_SETUP.urlMax)),
  /** SHA-256 of the certificate's DER bytes, lowercase hex without separators. */
  fingerprint: z.string().check(z.regex(FRAME_SETUP.fingerprint)),
  /** SHA-256 of Visor's certificate authority's DER bytes, the same form. */
  ca: z.optional(z.string().check(z.regex(FRAME_SETUP.fingerprint))),
  code: z.string().check(z.minLength(FRAME_SETUP.code.min), z.maxLength(FRAME_SETUP.code.max)),
});

export type FrameSetup = z.infer<typeof FrameSetupSchema>;

export const FramePairSchema = z.strictObject({
  code: FrameSetupSchema.shape.code,
  name: z.optional(z.string().check(z.maxLength(FRAME_LIMITS.deviceName))),
  device: z.optional(z.string().check(z.trim(), z.maxLength(FRAME_LIMITS.deviceName))),
});

export const FrameWeatherSchema = z.object({
  temperature: z.number(),
  unit: z.string(),
  condition: z.string(),
  high: z.optional(z.number()),
  low: z.optional(z.number()),
});

export type FrameWeather = z.infer<typeof FrameWeatherSchema>;

const notes = z.string().check(z.maxLength(FRAME_LIMITS.notes));

export const FrameEventSchema = z.object({
  id,
  title: text,
  start: instant,
  end: z.optional(instant),
  allDay: z.boolean(),
  calendar: z.optional(text),
  location: z.optional(text),
  notes: z.optional(notes),
});

export type FrameEvent = z.infer<typeof FrameEventSchema>;

export const FrameTodoLinkSchema = z.object({
  kind: z.enum(['web', 'chat']),
  label: text,
  chat: z.optional(id),
});

export const FrameTodoSchema = z.object({
  id,
  title: text,
  /** Local date, `YYYY-MM-DD`; none for an undated todo. */
  due: z.optional(z.string()),
  overdue: z.boolean(),
  done: z.boolean(),
  notes: z.optional(notes),
  repeats: z.optional(z.boolean()),
  links: z.optional(z.array(FrameTodoLinkSchema).check(z.maxLength(6))),
});

/**
 * What a frame may do to a need. The server maps each id to the real operation: approve the waiting
 * stage, snooze the conversation an hour, dismiss the row, mark a due todo done, or send the n-th
 * (0-based) answer the agent offered as `reply:<n>`.
 */
export const FrameNeedActionSchema = z.object({
  id,
  label: text,
  primary: z.optional(z.boolean()),
});

export const FRAME_INSTANCE_GLYPHS = ['laptop', 'monitor', 'server', 'house', 'cloud'] as const;

// As instances' colors are; not imported from there, which would bring URL parsing the frame lacks.
const hexColor = z.string().check(z.regex(/^#[\da-f]{6}$/i));

export const FrameInstanceSchema = z.object({
  name: text,
  color: hexColor,
  ink: hexColor,
  icon: z.optional(z.enum(FRAME_INSTANCE_GLYPHS)),
});

export type FrameInstance = z.infer<typeof FrameInstanceSchema>;

export const FrameNeedSchema = z.object({
  id,
  kind: z.enum([
    'approval',
    'question',
    'review',
    'event',
    'todo',
    'blocked',
    'completed',
    'other',
  ]),
  title: text,
  ref: z.optional(text),
  detail: z.optional(text),
  at: z.optional(instant),
  actions: z.array(FrameNeedActionSchema).check(z.maxLength(4)),
  chat: z.optional(id),
  instance: z.optional(FrameInstanceSchema),
});

export type FrameNeed = z.infer<typeof FrameNeedSchema>;

export const FrameWorkSchema = z.object({
  id,
  title: text,
  ref: z.optional(text),
  stage: z.optional(text),
  detail: z.optional(text),
  running: z.boolean(),
  next: z.optional(instant),
  /**
   * A chat outside every project's key, when the frame may open its conversation at
   * `GET /api/frame/chats/:key`; tickets, project chats and crons have none. A linked instance's
   * chat has a key Visor reads there.
   */
  chat: z.optional(id),
  instance: z.optional(FrameInstanceSchema),
});

const FrameSaidSchema = z.object({
  id,
  from: z.enum(['owner', 'visor']),
  text: z.string().check(z.maxLength(FRAME_LIMITS.chatText)),
  // oxlint-disable-next-line visor/comments -- frame apps from before reports
  /**
   * The linked instance whose report this is, drawn under its own name and badge. A report is
   * `visor` as well, so a frame from before reports reads it as one of Visor's answers.
   */
  instance: z.optional(FrameInstanceSchema),
});

const chat = {
  title: text,
  running: z.boolean(),
  on: z.optional(text),
  instance: z.optional(FrameInstanceSchema),
};

// oxlint-disable-next-line visor/comments -- linked Visors can run different versions
/** A chat as one instance gives it to another, whose version can differ, so it's only words. */
export const FrameChatWordsSchema = z.object({
  ...chat,
  messages: z.array(FrameSaidSchema).check(z.maxLength(FRAME_LIMITS.chatMessages)),
});

export type FrameChatWords = z.infer<typeof FrameChatWordsSchema>;

// oxlint-disable-next-line visor/comments -- the wall frame's app updates on its own
/** A chat as a frame draws it. Only a frame app from before `blocks` still reads `text`. */
export const FrameChatSchema = z.object({
  ...chat,
  messages: z
    .array(z.extend(FrameSaidSchema, { blocks: z.array(ReplyBlockSchema) }))
    .check(z.maxLength(FRAME_LIMITS.chatMessages)),
});

export type FrameChat = z.infer<typeof FrameChatSchema>;

/**
 * What `POST /api/frame/chats/:key/listen` answers: the voice satellite that's now listening. What
 * the owner says next goes to that chat rather than the day's Home Assistant chat.
 */
export const FrameListeningSchema = z.object({ satellite: text });

export type FrameListening = z.infer<typeof FrameListeningSchema>;

export const FrameTodaySchema = z.object({
  weather: z.optional(FrameWeatherSchema),
  events: z.array(FrameEventSchema).check(z.maxLength(FRAME_LIMITS.events)),
  tomorrow: z.optional(FrameEventSchema),
  todos: z.array(FrameTodoSchema).check(z.maxLength(FRAME_LIMITS.todos)),
  needs: z.array(FrameNeedSchema).check(z.maxLength(FRAME_LIMITS.needs)),
  needsCount: z.number(),
  working: z.array(FrameWorkSchema).check(z.maxLength(FRAME_LIMITS.working)),
});

export type FrameToday = z.infer<typeof FrameTodaySchema>;

export const FrameEntityKindSchema = z.enum([
  'light',
  'switch',
  'fan',
  'climate',
  'lock',
  'cover',
  'media',
  'scene',
  'sensor',
  'binary_sensor',
  'vacuum',
  'alarm',
  'person',
]);

export const FrameArmModeSchema = z.enum(['home', 'away', 'night', 'vacation']);

export const FrameSceneMemberSchema = z.object({
  id,
  name: text,
  state: z.string().check(z.maxLength(100)),
});

export const FrameRoomSchema = z.object({ id, name: text });

export const FrameRoutineSchema = z.object({ id, name: text, icon: z.optional(FrameIconSchema) });

export const FrameChoiceSchema = z.object({
  id,
  name: text,
  option: z.string(),
  options: z.array(z.string()).check(z.maxLength(20)),
});

export const FrameMediaControlSchema = z.enum(['seek', 'volume', 'shuffle', 'repeat', 'group']);

export type FrameMediaControl = z.infer<typeof FrameMediaControlSchema>;

// oxlint-disable-next-line visor/comments -- both frames step through repeat taps in this order
/** In the order a tap on a speaker's repeat button steps through them. */
export const FRAME_MEDIA_REPEATS = ['off', 'all', 'one'] as const;

export const FrameEntitySchema = z.object({
  id,
  kind: FrameEntityKindSchema,
  name: text,
  /**
   * The name without its device's, like "Temperature" for "Office Multisensor Temperature", when
   * Home Assistant's names give one. Cards show their own title, else this, else `name`.
   */
  shortName: z.optional(text),
  area: z.optional(id),
  state: z.string(),
  sensitive: z.boolean(),
  /** A light's: whether it dims, from Home Assistant's `supported_color_modes`, even while off. */
  dimmable: z.optional(z.boolean()),
  brightness: z.optional(z.number()),
  colorTemp: z.optional(z.number()),
  minColorTemp: z.optional(z.number()),
  maxColorTemp: z.optional(z.number()),
  rgb: z.optional(z.tuple([z.number(), z.number(), z.number()])),
  current: z.optional(z.number()),
  target: z.optional(z.number()),
  unit: z.optional(z.string()),
  humidity: z.optional(z.number()),
  hvacAction: z.optional(z.string()),
  hvacModes: z.optional(z.array(z.string())),
  fanMode: z.optional(z.string()),
  fanModes: z.optional(z.array(z.string())),
  preset: z.optional(z.string()),
  presets: z.optional(z.array(z.string())),
  mediaTitle: z.optional(text),
  mediaArtist: z.optional(text),
  mediaAlbum: z.optional(text),
  mediaDuration: z.optional(z.number()),
  mediaPosition: z.optional(z.number()),
  mediaPositionAt: z.optional(instant),
  mediaSource: z.optional(text),
  /** Its artwork's version, to fetch it from `/api/frame/home/media-art/:id/:version`. */
  mediaArt: z.optional(z.string().check(z.regex(/^[a-z0-9]{1,40}$/))),
  volume: z.optional(z.number()),
  muted: z.optional(z.boolean()),
  shuffle: z.optional(z.boolean()),
  repeat: z.optional(z.enum(FRAME_MEDIA_REPEATS)),
  /** The speakers playing with it, itself first when it leads, from Home Assistant's group. */
  groupMembers: z.optional(z.array(id).check(z.maxLength(20))),
  mediaControls: z.optional(z.array(FrameMediaControlSchema).check(z.maxLength(8))),
  canStop: z.optional(z.boolean()),
  deviceClass: z.optional(z.string()),
  /** A cover's position and tilt, 0 closed to 100 open, only when it reports and can set them. */
  position: z.optional(z.number()),
  tilt: z.optional(z.number()),
  percentage: z.optional(z.number()),
  speeds: z.optional(z.int().check(z.minimum(1), z.maximum(100))),
  oscillating: z.optional(z.boolean()),
  direction: z.optional(z.enum(['forward', 'reverse'])),
  doorOpen: z.optional(z.boolean()),
  battery: z.optional(z.number()),
  fanSpeed: z.optional(z.string()),
  fanSpeeds: z.optional(z.array(z.string())),
  rooms: z.optional(z.array(FrameRoomSchema).check(z.maxLength(40))),
  routines: z.optional(z.array(FrameRoutineSchema).check(z.maxLength(8))),
  choices: z.optional(z.array(FrameChoiceSchema).check(z.maxLength(6))),
  mapVersion: z.optional(z.string().check(z.maxLength(80))),
  since: z.optional(instant),
  power: z.optional(z.object({ value: z.number(), unit: z.string().check(z.maxLength(20)) })),
  members: z.optional(z.array(FrameSceneMemberSchema).check(z.maxLength(12))),
  armModes: z.optional(z.array(FrameArmModeSchema).check(z.maxLength(4))),
  code: z.optional(z.enum(['number', 'text'])),
  codeToArm: z.optional(z.boolean()),
});

export type FrameEntity = z.infer<typeof FrameEntitySchema>;

export const FrameAreaSchema = z.object({
  id,
  name: text,
  /**
   * Drawn on the area's chip: in the `home` section, the owner's pick, else Home Assistant's own
   * area icon mapped to the nearest shared one, else none. In the owner's catalog, Home
   * Assistant's alone.
   */
  icon: z.optional(FrameIconSchema),
});

const FrameHomeSchema = z.object({
  connected: z.boolean(),
  areas: z.array(FrameAreaSchema),
  entities: z.array(FrameEntitySchema).check(z.maxLength(FRAME_LIMITS.pinned)),
});

export type FrameHome = z.infer<typeof FrameHomeSchema>;

export const FrameServiceSchema = z.enum([
  'turn_on',
  'turn_off',
  'toggle',
  'lock',
  'unlock',
  'open_cover',
  'close_cover',
  'stop_cover',
  'set_cover_position',
  'set_cover_tilt_position',
  'set_temperature',
  'set_hvac_mode',
  'set_fan_mode',
  'set_preset_mode',
  'set_percentage',
  'oscillate',
  'set_direction',
  'media_play_pause',
  'media_next_track',
  'media_previous_track',
  'start',
  'pause',
  'stop',
  'return_to_base',
  'locate',
  'set_fan_speed',
  'clean_area',
  'clean_zone',
  'press',
  'select_option',
  'volume_set',
  'media_seek',
  'shuffle_set',
  'repeat_set',
  'join',
  'unjoin',
  'set_value',
  'alarm_arm_home',
  'alarm_arm_away',
  'alarm_arm_night',
  'alarm_arm_vacation',
  'alarm_disarm',
]);

export const FRAME_ALARM_CODE_MAX = 12;

export const FrameHomeCallSchema = z.strictObject({
  entity: id,
  service: FrameServiceSchema,
  data: z.optional(
    z.strictObject({
      brightness: z.optional(z.number().check(z.minimum(0), z.maximum(100))),
      colorTemp: z.optional(z.number().check(z.minimum(1000), z.maximum(10_000))),
      /**
       * In the thermostat's own unit: 4 to 95 covers Celsius and Fahrenheit setpoints. The server
       * also holds it within the thermostat's `min_temp` and `max_temp`.
       */
      temperature: z.optional(z.number().check(z.minimum(4), z.maximum(95))),
      mode: z.optional(z.string().check(z.maxLength(40))),
      /**
       * Where `set_cover_position` or `set_cover_tilt_position` moves a cover, 0 closed to 100 open,
       * which the server holds it to; or where a speaker's `media_seek` goes, in seconds.
       */
      position: z.optional(z.number().check(z.minimum(0), z.maximum(86_400))),
      percentage: z.optional(z.int().check(z.minimum(0), z.maximum(100))),
      oscillating: z.optional(z.boolean()),
      areas: z.optional(z.array(id).check(z.minLength(1), z.maxLength(40))),
      /** The rectangle `clean_zone` cleans, in its map's cells: two opposite corners, x, y, x, y. */
      zone: z.optional(
        z
          .tuple([z.number(), z.number(), z.number(), z.number()])
          .check(z.refine((corners) => corners.every((value) => value >= 0 && value <= 400))),
      ),
      /**
       * The button `press` presses, the select `select_option` sets, or a vacuum's switch
       * `turn_on` and `turn_off` flip or number `set_value` sets, from the entity's card.
       */
      part: z.optional(id),
      volume: z.optional(z.number().check(z.minimum(0), z.maximum(100))),
      shuffle: z.optional(z.boolean()),
      members: z.optional(z.array(id).check(z.minLength(1), z.maxLength(20))),
      value: z.optional(z.number().check(z.minimum(-10_000), z.maximum(10_000))),
      code: z.optional(z.string().check(z.regex(/^\d+$/), z.maxLength(FRAME_ALARM_CODE_MAX))),
    }),
  ),
  confirm: z.optional(z.string().check(z.maxLength(128))),
});

export type FrameHomeCall = z.infer<typeof FrameHomeCallSchema>;

/** A sensitive call answers `confirm` first; the frame asks, then repeats the call with its token. */
export const FrameCallResultSchema = z.union([
  z.object({ status: z.literal('done') }),
  z.object({
    status: z.literal('confirm'),
    confirm: z.string(),
    title: text,
    body: text,
    label: text,
  }),
]);

export type FrameCallResult = z.infer<typeof FrameCallResultSchema>;

export const FrameVoiceSchema = z.object({
  phase: z.enum(['idle', 'listening', 'thinking', 'speaking']),
  satellite: z.optional(text),
  heard: z.optional(z.string().check(z.maxLength(1000))),
  reply: z.optional(z.string().check(z.maxLength(2000))),
  at: instant,
});

export type FrameVoice = z.infer<typeof FrameVoiceSchema>;

export const FrameForecastHourSchema = z.object({
  at: instant,
  temperature: z.number(),
  condition: z.string(),
  /** Chance of precipitation, percent. */
  precipitation: z.optional(z.number()),
  /** In the weather's `windUnit`. */
  windSpeed: z.optional(z.number()),
});

export type FrameForecastHour = z.infer<typeof FrameForecastHourSchema>;

export const FrameForecastDaySchema = z.object({
  /** Local date, `YYYY-MM-DD`. */
  date: z.string(),
  high: z.number(),
  low: z.optional(z.number()),
  condition: z.string(),
  precipitation: z.optional(z.number()),
});

export type FrameForecastDay = z.infer<typeof FrameForecastDaySchema>;

export const FrameWeatherNowSchema = z.object({
  ...FrameWeatherSchema.shape,
  apparent: z.optional(z.number()),
  humidity: z.optional(z.number()),
  windSpeed: z.optional(z.number()),
  /** Degrees, where the wind comes from. */
  windBearing: z.optional(z.number()),
  windUnit: z.optional(z.string()),
  uv: z.optional(z.number()),
  dewPoint: z.optional(z.number()),
  pressure: z.optional(z.number()),
  pressureUnit: z.optional(z.string()),
  visibility: z.optional(z.number()),
  visibilityUnit: z.optional(z.string()),
  /** Percent of the sky. */
  cloudCoverage: z.optional(z.number()),
});

export type FrameWeatherNow = z.infer<typeof FrameWeatherNowSchema>;

const FrameForecastSchema = z.object({
  now: z.optional(FrameWeatherNowSchema),
  hourly: z.array(FrameForecastHourSchema).check(z.maxLength(24)),
  daily: z.array(FrameForecastDaySchema).check(z.maxLength(7)),
  sunrise: z.optional(instant),
  sunset: z.optional(instant),
});

export type FrameForecast = z.infer<typeof FrameForecastSchema>;

export const FramePhotoOrderSchema = z.enum(['album', 'shuffle']);

export type FramePhotoOrder = z.infer<typeof FramePhotoOrderSchema>;

export const FRAME_PHOTO_ORDERS = [
  { id: 'album', label: 'In order' },
  { id: 'shuffle', label: 'Shuffled' },
] as const satisfies readonly { id: FramePhotoOrder; label: string }[];

export const FRAME_PHOTO_FITS = {
  fit: { label: 'Whole photo', about: "Shows all of it, on the theme's background." },
  fill: {
    label: 'Fill the screen',
    about: 'Crops around faces Immich found, or what stands out.',
  },
} as const;

/**
 * Where to keep a photo when it's cropped and nothing better is known: centered across and a little
 * above the middle, where a subject usually sits.
 */
export const FRAME_PHOTO_FOCUS = [0.5, 0.4] as const satisfies readonly [number, number];

// oxlint-disable-next-line visor/comments -- must match the web frame's idle.css
/**
 * How the slideshow fits a photo: it covers the screen when that crops at most `cropLimit` of it,
 * and two portraits side by side keep `pairGap` px between them, as the web frame's `idle.css` draws.
 */
export const FRAME_PHOTO_FIT = { cropLimit: 0.1, pairGap: 16 } as const;

// oxlint-disable-next-line visor/comments -- must match the web frame's idle.css
/** How long the slideshow's crossfade takes, as `idle.css` draws it, and how soon it moves past a photo that didn't load. */
export const FRAME_SLIDESHOW = { fadeMs: 1200, retryMs: 10_000 } as const;

export const FRAME_GATES = {
  voiceLingerMs: 8000,
  cameraLingerMs: 10_000,
  ringMs: 60_000,
  climatePauseMs: 600,
} as const;

type FrameSize = { width: number; height: number };

export const framePhotoCovers = (photo: FrameSize, box: FrameSize) => {
  if (!photo.width || !photo.height || !box.width || !box.height) return true;

  const photoRatio = photo.width / photo.height;
  const boxRatio = box.width / box.height;
  const crop = photoRatio > boxRatio ? 1 - boxRatio / photoRatio : 1 - photoRatio / boxRatio;

  return crop <= FRAME_PHOTO_FIT.cropLimit;
};

export const FRAME_FIT_CASES: readonly {
  name: string;
  photo: FrameSize;
  box: FrameSize;
  covers: boolean;
}[] = [
  {
    name: "the screen's own shape",
    photo: { width: 1280, height: 800 },
    box: { width: 1280, height: 800 },
    covers: true,
  },
  {
    name: 'a crop of exactly a tenth',
    photo: { width: 1280, height: 720 },
    box: { width: 1280, height: 800 },
    covers: true,
  },
  {
    name: 'a little taller than the screen',
    photo: { width: 1440, height: 960 },
    box: { width: 1280, height: 800 },
    covers: true,
  },
  {
    name: 'four by three',
    photo: { width: 1600, height: 1200 },
    box: { width: 1280, height: 800 },
    covers: false,
  },
  {
    name: 'a third wider than tall',
    photo: { width: 1067, height: 800 },
    box: { width: 1280, height: 800 },
    covers: false,
  },
  {
    name: 'a portrait on the whole screen',
    photo: { width: 800, height: 1200 },
    box: { width: 1280, height: 800 },
    covers: false,
  },
  {
    name: 'a portrait in half the screen',
    photo: { width: 600, height: 800 },
    box: { width: 632, height: 800 },
    covers: true,
  },
];

export const FramePhotosSchema = z.object({
  album: z.optional(text),
  seconds: z.number(),
  order: FramePhotoOrderSchema,
  photos: z
    .array(
      z.object({
        id,
        focus: z.optional(z.tuple([share, share])),
      }),
    )
    .check(z.maxLength(FRAME_LIMITS.photos)),
});

export type FramePhotos = z.infer<typeof FramePhotosSchema>;

/** When the frame dims to its night clock, as local 24-hour `HH:MM`; equal times mean no night. */
export const FrameNightSchema = z.object({ start: ClockTimeSchema, end: ClockTimeSchema });

export type FrameNight = z.infer<typeof FrameNightSchema>;

export const frameClockMinutes = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export const isFrameNight = (minute: number, night: FrameNight) => {
  const start = frameClockMinutes(night.start);
  const end = frameClockMinutes(night.end);

  if (start === end) return false;

  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
};

const DAY_MS = 86_400_000;

const wrap = (value: number, size: number) => ((value % size) + size) % size;

// oxlint-disable-next-line visor/comments -- avoids screen burn-in
/**
 * How far the night clock moves from the middle on a local date (`month` from 1), in px, so a still
 * clock doesn't burn into the screen: a new place each day, within 24 across and 12 down.
 */
export const frameNightOffset = (year: number, month: number, day: number) => {
  const days = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(2020, 0, 1)) / DAY_MS);

  return { x: wrap(days * 37, 49) - 24, y: wrap(days * 53, 25) - 12 };
};

export const FRAME_NIGHT_OFFSET_CASES: readonly {
  year: number;
  month: number;
  day: number;
  x: number;
  y: number;
}[] = [
  { year: 2020, month: 1, day: 1, x: -24, y: -12 },
  { year: 2026, month: 3, day: 8, x: -23, y: 12 },
  { year: 2026, month: 11, day: 12, x: -22, y: 9 },
  { year: 2027, month: 1, day: 1, x: 15, y: 9 },
  { year: 2019, month: 12, day: 31, x: -12, y: 10 },
];

export const FRAME_NIGHT_CASES: readonly {
  name: string;
  night: FrameNight;
  minute: number;
  dark: boolean;
}[] = [
  {
    name: 'late evening in hours that cross midnight',
    night: { start: '23:00', end: '06:00' },
    minute: 23 * 60 + 30,
    dark: true,
  },
  {
    name: 'small hours in hours that cross midnight',
    night: { start: '23:00', end: '06:00' },
    minute: 2 * 60,
    dark: true,
  },
  {
    name: 'the last minute before the end',
    night: { start: '22:00', end: '07:00' },
    minute: 6 * 60 + 59,
    dark: true,
  },
  {
    name: 'the end minute is day',
    night: { start: '23:00', end: '06:00' },
    minute: 6 * 60,
    dark: false,
  },
  { name: 'noon', night: { start: '23:00', end: '06:00' }, minute: 12 * 60, dark: false },
  {
    name: 'the start minute is night',
    night: { start: '13:00', end: '15:00' },
    minute: 13 * 60,
    dark: true,
  },
  {
    name: 'inside hours within one day',
    night: { start: '13:00', end: '15:00' },
    minute: 14 * 60,
    dark: true,
  },
  {
    name: 'after hours within one day',
    night: { start: '13:00', end: '15:00' },
    minute: 15 * 60 + 30,
    dark: false,
  },
  {
    name: 'equal times mean no night',
    night: { start: '00:00', end: '00:00' },
    minute: 0,
    dark: false,
  },
];

/**
 * The brightness sliders' ranges, in whole percent of the backlight: never so dim by day that the
 * frame looks off, and a night clock that stays dim. The day's slider sits at `day.start` while the
 * frame keeps its own brightness, and a level chosen from there starts at it.
 */
export const FRAME_BRIGHTNESS_RANGE = {
  day: { min: 5, max: 100, start: 100 },
  night: { min: 1, max: 40 },
} as const;

const backlight = ({ min, max }: { min: number; max: number }) =>
  z.int().check(z.gte(min), z.lte(max));

/**
 * How bright the frame's screen is, in whole percent of its backlight: `day` while it's awake or
 * showing photos, left out to keep the frame's own system brightness, and `night` on the night
 * clock. Settings, Frame and the frame's quick controls both set it, and every frame follows.
 */
export const FrameBrightnessSchema = z.object({
  day: z.optional(backlight(FRAME_BRIGHTNESS_RANGE.day)),
  night: backlight(FRAME_BRIGHTNESS_RANGE.night),
});

export type FrameBrightness = z.infer<typeof FrameBrightnessSchema>;

/**
 * Visor's active theme, as Settings, Appearance sets it: every color and shadow as a concrete
 * `#rrggbb` or `rgba()` value (never `var()` or `color-mix()`), keyed by the app's CSS variable
 * name without dashes, like `bg`, `accent`, `accent-soft` or `shadow-popover`. The frame sets each
 * as `--<name>` on `:root`.
 */
export const FrameThemeSchema = z.object({
  id,
  name: text,
  scheme: z.enum(['dark', 'light']),
  tokens: z.record(z.string().check(z.maxLength(60)), z.string().check(z.maxLength(120))),
});

export type FrameTheme = z.infer<typeof FrameThemeSchema>;

export const FRAME_GRID = { columns: 16, rows: 10, cell: 80 } as const;

export const FrameCardKindSchema = z.enum([
  'needs',
  'events',
  'calendar',
  'working',
  'todos',
  'clock',
  'weather-now',
  'weather-hourly',
  'weather-daily',
  'entity',
  'camera',
  'server',
  'containers',
]);

export type FrameCardKind = z.infer<typeof FrameCardKindSchema>;

/** The idle timeouts the owner can choose, in seconds; 0 is never. */
export const FRAME_IDLE_AFTER = [30, 60, 120, 300, 600, 0] as const;

export const FRAME_IDLE_AFTER_DEFAULT = 60;

export const FrameIdleAfterSchema = z.literal(FRAME_IDLE_AFTER);

export type FrameIdleAfter = (typeof FRAME_IDLE_AFTER)[number];

export const FRAME_LIGHT_STEPS = [10, 30, 50, 75, 100] as const;

export const FrameLightStepsSchema = z.array(z.int().check(z.minimum(1), z.maximum(100))).check(
  z.length(FRAME_LIGHT_STEPS.length),
  z.refine((steps) => steps.every((step, index) => index === 0 || step > (steps[index - 1] ?? 0)), {
    message: 'Brightness steps go up from left to right.',
  }),
);

export const FRAME_TITLE_MAX = 40;

export const FRAME_PAGE_CARDS_MAX = 32;

export const FRAME_TABS_MAX = 6;

export const FRAME_IDLE_CARDS_MAX = 8;

export const FrameCardSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(64)),
  kind: FrameCardKindSchema,
  entity: z.optional(z.string().check(z.maxLength(200))),
  system: z.optional(z.string().check(z.minLength(1), z.maxLength(64))),
  x: z.int().check(z.minimum(0), z.maximum(FRAME_GRID.columns - 1)),
  y: z.int().check(z.minimum(0), z.maximum(FRAME_GRID.rows - 1)),
  w: z.int().check(z.minimum(1), z.maximum(FRAME_GRID.columns)),
  h: z.int().check(z.minimum(1), z.maximum(FRAME_GRID.rows)),
  title: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(FRAME_TITLE_MAX))),
  icon: z.optional(FrameIconSchema),
  /** A camera's: fill the frame while its doorbell rings. Unset means yes. */
  ring: z.optional(z.boolean()),
  /** A light's five quick brightness steps, ascending; unset means `FRAME_LIGHT_STEPS`. */
  steps: z.optional(FrameLightStepsSchema),
  controls: z.optional(z.boolean()),
});

export type FrameCard = z.infer<typeof FrameCardSchema>;

/** A card with every field at its longest, its title in three-byte characters, is under this as JSON. */
export const FRAME_CARD_BYTES = 1024;

export const FRAME_PAGES_MAX = 5;

export const FramePageSchema = z.object({
  cards: z.array(FrameCardSchema).check(z.maxLength(FRAME_PAGE_CARDS_MAX)),
});

export type FramePage = z.infer<typeof FramePageSchema>;

export const FrameScreenSchema = z.object({
  // oxlint-disable-next-line visor/comments -- the tabs in DEFAULT_FRAME_LAYOUT
  /** `today`, `home`, `weather`, `calendar` or `tab-<n>`. */
  id: z.string().check(z.minLength(1), z.maxLength(40)),
  title: z.string().check(z.minLength(1), z.maxLength(FRAME_TITLE_MAX)),
  areaChips: z.boolean(),
  /**
   * Each page's cards as one block in the middle of the space below the header and chips, when
   * they leave room. Only how the frame draws them: the cards' `x` and `y` stay as saved.
   */
  center: z.optional(z.boolean()),
  icon: z.optional(FrameIconSchema),
  /**
   * The tab's pages, swiped through in order; at least one. A card id is unique across the tab,
   * and an entity is on one of its pages at most.
   */
  pages: z.array(FramePageSchema).check(z.minLength(1), z.maxLength(FRAME_PAGES_MAX)),
});

export type FrameScreen = z.infer<typeof FrameScreenSchema>;

export const FRAME_IDLE_KINDS = ['clock', 'weather-now', 'events', 'todos', 'needs'] as const;

/**
 * The see-through panels under the cards over the photos: how opaque the theme's background is in
 * them, in percent, and how far the photo behind them blurs, in px on the 1280 by 800 frame.
 */
export const FRAME_PANEL = {
  opacity: { min: 0, max: 100, default: 74 },
  blur: { min: 0, max: 24, default: 0 },
  strongLift: 16,
} as const;

export const FrameLayoutSchema = z.object({
  scale: z.enum(['compact', 'standard', 'large']),
  /**
   * Seconds without a touch before the frame goes back to the photos, or 0 for never: then the
   * dashboard stays until the photos button. Night still takes over. Unset means 60.
   */
  idleAfter: z.optional(FrameIdleAfterSchema),
  areaIcons: z.optional(
    z.record(z.string().check(z.minLength(1), z.maxLength(200)), FrameIconSchema),
  ),
  /** The tabs, in order; at least one. Row 0 of every tab is the header. */
  tabs: z.array(FrameScreenSchema).check(z.minLength(1), z.maxLength(FRAME_TABS_MAX)),
  idle: z.array(FrameCardSchema).check(z.maxLength(FRAME_IDLE_CARDS_MAX)),
  photoFit: z.enum(['fit', 'fill']),
  panelOpacity: z.optional(
    z.int().check(z.minimum(FRAME_PANEL.opacity.min), z.maximum(FRAME_PANEL.opacity.max)),
  ),
  panelBlur: z.optional(
    z.int().check(z.minimum(FRAME_PANEL.blur.min), z.maximum(FRAME_PANEL.blur.max)),
  ),
});

export type FrameLayout = z.infer<typeof FrameLayoutSchema>;

export const DEFAULT_FRAME_LAYOUT = {
  scale: 'standard',
  idleAfter: FRAME_IDLE_AFTER_DEFAULT,
  tabs: [
    {
      id: 'today',
      title: 'Today',
      areaChips: false,
      pages: [
        {
          cards: [
            { id: 'events', kind: 'events', x: 0, y: 1, w: 10, h: 4 },
            { id: 'weather', kind: 'weather-now', x: 10, y: 1, w: 6, h: 4 },
            { id: 'needs', kind: 'needs', x: 0, y: 5, w: 5, h: 5 },
            { id: 'todos', kind: 'todos', x: 5, y: 5, w: 6, h: 5 },
            { id: 'working', kind: 'working', x: 11, y: 5, w: 5, h: 5 },
          ],
        },
      ],
    },
    {
      id: 'calendar',
      title: 'Calendar',
      areaChips: false,
      pages: [{ cards: [{ id: 'calendar', kind: 'calendar', x: 0, y: 1, w: 16, h: 9 }] }],
    },
    { id: 'home', title: 'Home', areaChips: true, pages: [{ cards: [] }] },
    {
      id: 'weather',
      title: 'Weather',
      areaChips: false,
      pages: [
        {
          cards: [
            { id: 'now', kind: 'weather-now', x: 0, y: 1, w: 6, h: 9 },
            { id: 'hourly', kind: 'weather-hourly', x: 6, y: 1, w: 10, h: 4 },
            { id: 'daily', kind: 'weather-daily', x: 6, y: 5, w: 10, h: 5 },
          ],
        },
      ],
    },
  ],
  idle: [
    { id: 'clock', kind: 'clock', x: 0, y: 7, w: 5, h: 3 },
    { id: 'events', kind: 'events', x: 11, y: 7, w: 5, h: 3 },
  ],
  photoFit: 'fit',
  panelOpacity: FRAME_PANEL.opacity.default,
  panelBlur: FRAME_PANEL.blur.default,
} as const satisfies FrameLayout;

export const FRAME_SCALES = { compact: 0.85, standard: 1, large: 1.2 } as const;

export const FRAME_HISTORY = {
  hours: 24,
  points: 48,
  refreshMs: 10 * 60_000,
} as const;

export const FrameHistorySeriesSchema = z.object({
  unit: z.optional(z.string().check(z.maxLength(20))),
  points: z.array(z.tuple([z.number(), z.number()])).check(z.maxLength(FRAME_HISTORY.points)),
});

const FrameHistorySchema = z.record(id, FrameHistorySeriesSchema);

export type FrameHistory = z.infer<typeof FrameHistorySchema>;

export const FrameEventNames = [
  'today',
  'home',
  'voice',
  'photos',
  'night',
  'brightness',
  'theme',
  'weather',
  'layout',
  'history',
  'cameras',
] as const;

/**
 * Beszel's servers, sent on the same stream but not in `FrameEventNames`: a frame keeps the event's
 * text at first paint and only its server cards' chunk checks it against `FrameServersSchema`
 * (`servers.ts`), so those schemas stay out of the first paint.
 */
export const FRAME_SERVERS_EVENT = 'servers';

// oxlint-disable-next-line visor/comments -- Visor, the web frame and the Android frame share it
/** `silenceMs` is two missed pings and some slack before a frame calls the link dead. */
export const FRAME_STREAM = {
  pingMs: 30_000,
  silenceMs: 70_000,
  firstRetryMs: 1000,
  lastRetryMs: 60_000,
} as const;

export const FRAME_NOTICE_MS = 6000;

// oxlint-disable-next-line visor/comments -- the web and Android frames hold a home control the same way
/** After Home Assistant took a change, what the owner set waits this long for it to report back. */
export const FRAME_HOME_SETTLE_MS = 10_000;

export const FRAME_CHAT = { pollMs: 5000, listenMs: 60_000 } as const;

export const FRAME_LINK_TITLE_MAX = 90;

// oxlint-disable-next-line visor/comments -- the web and Android frames reveal a reply the same way
/** Past this many words a voice reply shows whole, rather than starting dozens of animations at once. */
export const FRAME_REVEAL_WORDS = 40;

export const FrameStreamSchemas = {
  today: FrameTodaySchema,
  home: FrameHomeSchema,
  voice: FrameVoiceSchema,
  photos: FramePhotosSchema,
  night: FrameNightSchema,
  brightness: FrameBrightnessSchema,
  theme: FrameThemeSchema,
  weather: FrameForecastSchema,
  layout: FrameLayoutSchema,
  history: FrameHistorySchema,
  cameras: FrameCamerasSchema,
} as const;

export const FrameTodoDoneSchema = z.strictObject({ done: z.boolean() });

export const FrameNeedDoSchema = z.strictObject({ action: id });

export type FrameSetupCreated = {
  setup: string;
  expiresAt: number;
  command: string;
  ca?: string;
};

export const FRAME_PHOTO_SECONDS = { min: 5, max: 3600, default: 30 } as const;

export const FRAME_NIGHT_DEFAULT: FrameNight = { start: '22:00', end: '07:00' };

export const FRAME_BRIGHTNESS_DEFAULT: FrameBrightness = { night: 5 };

export const FRAME_RECENT_PHOTOS = 120;

export const FRAME_RECENT_PHOTOS_NAME = 'Recent photos';

export const FramePhotoSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('album'), id }),
  z.object({ kind: z.literal('recent') }),
]);

export type FramePhotoSource = z.infer<typeof FramePhotoSourceSchema>;

/** What the owner changes; each field left out keeps its saved value, and `source: null` clears it. */
export const FrameSettingsUpdateSchema = z.strictObject({
  photoSeconds: z.optional(
    z.int().check(z.gte(FRAME_PHOTO_SECONDS.min), z.lte(FRAME_PHOTO_SECONDS.max)),
  ),
  night: z.optional(FrameNightSchema),
  brightness: z.optional(FrameBrightnessSchema),
  source: z.optional(z.nullable(FramePhotoSourceSchema)),
  photoOrder: z.optional(FramePhotoOrderSchema),
  layout: z.optional(FrameLayoutSchema),
});

export type FrameSettingsUpdate = z.infer<typeof FrameSettingsUpdateSchema>;

export const FrameAlbumSchema = z.object({ id, name: text, count: z.number() });

export type FrameAlbum = z.infer<typeof FrameAlbumSchema>;

export const FRAME_ALBUMS_MAX = 500;

export const FramePhotoChoicesSchema = z.object({
  connected: z.boolean(),
  source: z.optional(FramePhotoSourceSchema),
  order: FramePhotoOrderSchema,
  albums: z.array(FrameAlbumSchema).check(z.maxLength(FRAME_ALBUMS_MAX)),
});

export type FramePhotoChoices = z.infer<typeof FramePhotoChoicesSchema>;

export const FramePhotoChoiceSchema = z.strictObject({
  source: z.optional(FramePhotoSourceSchema),
  order: z.optional(FramePhotoOrderSchema),
});

export type FramePhotoChoice = z.infer<typeof FramePhotoChoiceSchema>;

export const FrameEntityOptionKindSchema = z.enum([...FrameEntityKindSchema.options, 'camera']);

export const FrameEntityOptionSchema = z.object({
  id,
  kind: FrameEntityOptionKindSchema,
  name: text,
  shortName: z.optional(text),
  area: z.optional(id),
  state: z.optional(z.string().check(z.maxLength(100))),
  unit: z.optional(z.string().check(z.maxLength(20))),
});

export type FrameEntityOption = z.infer<typeof FrameEntityOptionSchema>;

export const FrameEntityCatalogSchema = z.object({
  connected: z.boolean(),
  areas: z.array(FrameAreaSchema),
  entities: z.array(FrameEntityOptionSchema),
});

export type FrameEntityCatalog = z.infer<typeof FrameEntityCatalogSchema>;

export const FRAME_APP_HEADER = 'x-visor-frame-app';

/** The SHA-256 of each certificate authority the native app trusts, comma separated. */
export const FRAME_CA_HEADER = 'x-visor-frame-ca';

export const FrameShowingSchema = z.strictObject({
  screen: z.string().check(z.minLength(1), z.maxLength(FRAME_LIMITS.showing)),
});

export const FrameRenameSchema = z.strictObject({
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(FRAME_LIMITS.deviceName)),
});

export const FrameDeviceSchema = z.object({
  id,
  name: text,
  model: z.optional(text),
  app: z.optional(text),
  build: z.optional(z.int()),
  signer: z.optional(text),
  /**
   * What the native app trusts, from `FRAME_CA_HEADER`: Visor's certificate authority, so a new
   * certificate from it keeps working, or only the certificate it was paired with.
   */
  trust: z.optional(z.enum(['authority', 'certificate'])),
  update: z.optional(FrameUpdateStatusSchema),
  online: z.boolean(),
  showing: z.optional(text),
  pairedAt: instant,
  seenAt: z.optional(instant),
});

export type FrameDevice = z.infer<typeof FrameDeviceSchema>;

export const FrameSettingsViewSchema = z.object({
  devices: z.array(FrameDeviceSchema),
  photoSeconds: z.number(),
  photoOrder: FramePhotoOrderSchema,
  night: FrameNightSchema,
  brightness: FrameBrightnessSchema,
  immich: z.object({
    configured: z.boolean(),
    source: z.optional(FramePhotoSourceSchema),
    /** Immich refused to say where the faces are: its key lacks `face.read`. */
    facesRefused: z.optional(z.boolean()),
    /** Immich refused to list the photos: its key lacks `asset.read`. */
    searchRefused: z.optional(z.boolean()),
  }),
  voice: z.array(z.object({ name: text })),
  lan: z.boolean(),
  layout: FrameLayoutSchema,
  app: z.optional(FrameAppSchema),
});

export type FrameSettingsView = z.infer<typeof FrameSettingsViewSchema>;
