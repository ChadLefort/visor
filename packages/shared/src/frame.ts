import * as z from 'zod/mini';

import { PEM_MAX } from './certificates';
import { FrameCamerasSchema } from './frame-camera';
import { FRAME_ICON_NAMES } from './frame-icon-names';
import { FrameAppSchema, FrameUpdateStatusSchema } from './frame-update';

/**
 * The frame: a wall photo frame (Android 6, WebView 106, 1280 by 800) that shows photos while idle,
 * Visor's day and the home's controls when touched, and the mascot while a Home Assistant voice
 * satellite listens. Visor serves its page at `FRAME_PAGE_PATH` and everything it reads or does goes
 * through `FRAME_API_PATH`, behind a paired frame's cookie rather than the owner's session.
 */
export const FRAME_PAGE_PATH = '/frame/';
export const FRAME_API_PATH = '/api/frame';

/**
 * What a frame asks Visor for, under `FRAME_API_PATH`: each route's path, its `:name` parts filled
 * by `framePath`. Both frames build their requests from these; Visor's routes answer them.
 */
export const FRAME_ROUTES = {
  pair: '/pair',
  stream: '/stream',
  showing: '/showing',
  brightness: '/brightness',
  photoSource: '/photo-source',
  photo: '/photos/:id',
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

type PartsOf<Path extends string> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? Name | PartsOf<Rest>
  : Path extends `${string}:${infer Name}`
    ? Name
    : never;

type RouteParts<R extends FrameRoute> = PartsOf<(typeof FRAME_ROUTES)[R]>;

/** A route's path from Visor's origin, each part encoded: `framePath('todo', { id })`. */
export const framePath = <R extends FrameRoute>(
  route: R,
  ...[parts]: [RouteParts<R>] extends [never] ? [] : [Record<RouteParts<R>, string>]
) => {
  const values: Readonly<Record<string, string>> = parts ?? {};

  return `${FRAME_API_PATH}${FRAME_ROUTES[route].replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(values[name] ?? ''))}`;
};

/** The cookie a paired frame carries. HttpOnly, Secure, SameSite=Strict. */
export const FRAME_COOKIE = 'visor_frame';

export const FRAME_LIMITS = {
  devices: 8,
  deviceName: 60,
  pinned: 64,
  photos: 500,
  events: 12,
  todos: 12,
  needs: 12,
  working: 6,
  title: 200,
  /** An event's or a todo's notes, as the frame shows them. */
  notes: 1000,
  /** A chat's latest messages the frame shows, and each one's length. */
  chatMessages: 30,
  chatText: 2000,
  /** A setup code holds for this long before the owner makes another. */
  setupMs: 10 * 60_000,
} as const;

/** One of the shared icons in `frame-icons.ts`, by name. */
export const FrameIconSchema = z.enum(FRAME_ICON_NAMES);

const text = z.string().check(z.maxLength(FRAME_LIMITS.title));
const id = z.string().check(z.minLength(1), z.maxLength(200));
const share = z.number().check(z.minimum(0), z.maximum(1));
const instant = z.string().check(z.maxLength(40));

/** The setup code's version, which a change in its fields bumps; the frame app refuses another. */
export const FRAME_SETUP_VERSION = 2;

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
  url: z.string().check(z.maxLength(200)),
  /** SHA-256 of the certificate's DER bytes, lowercase hex without separators. */
  fingerprint: z.string().check(z.regex(/^[0-9a-f]{64}$/)),
  /** SHA-256 of Visor's certificate authority's DER bytes, the same form. */
  ca: z.optional(z.string().check(z.regex(/^[0-9a-f]{64}$/))),
  /** One-time pairing code, exchanged at `POST /api/frame/pair` for the frame's cookie. */
  code: z.string().check(z.minLength(16), z.maxLength(128)),
});

export type FrameSetup = z.infer<typeof FrameSetupSchema>;

export const FramePairSchema = z.strictObject({
  code: FrameSetupSchema.shape.code,
  name: z.optional(z.string().check(z.maxLength(FRAME_LIMITS.deviceName))),
  /**
   * The device's maker and model, like "YHK AEEZO", which Settings shows beside the frame's name.
   * New frames are named "Wall frame" whatever the device says.
   */
  device: z.optional(z.string().check(z.trim(), z.maxLength(FRAME_LIMITS.deviceName))),
});

// Today: Visor's day, already filtered and ordered by the server so the frame only draws it.

export const FrameWeatherSchema = z.object({
  temperature: z.number(),
  unit: z.string(),
  /** Home Assistant's condition, like `partlycloudy`. */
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
  /** For the event's details: the calendar it's on, where it is and its notes, as plain text. */
  calendar: z.optional(text),
  location: z.optional(text),
  notes: z.optional(notes),
});

export type FrameEvent = z.infer<typeof FrameEventSchema>;

/**
 * One of a todo's links, as the frame shows it: a web page by its site, which the frame can't
 * open; a chat or ticket by its title, with its key when the frame can show its conversation.
 */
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
  /** Due before today. */
  overdue: z.boolean(),
  done: z.boolean(),
  /** For the todo's details: its notes as plain text, and whether it comes back once done. */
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

export type FrameNeedAction = z.infer<typeof FrameNeedActionSchema>;

/**
 * The frame's icons a linked instance's badge may show: the machines', which are Lucide's. The
 * systems' logos aren't, so those badges show the name's first letter, as one without an icon does.
 */
export const FRAME_INSTANCE_GLYPHS = ['laptop', 'monitor', 'server', 'house', 'cloud'] as const;

// As instances' colors are; not imported from there, which would bring URL parsing the frame lacks.
const hexColor = z.string().check(z.regex(/^#[\da-f]{6}$/i));

/** A linked instance as its badge shows it: its color, the text on it and its icon. */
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
  /** A ticket key or pull request number, drawn in mono. */
  ref: z.optional(text),
  /** The stage or the asker, like "Validate passed" or "Kitchen lights". */
  detail: z.optional(text),
  at: z.optional(instant),
  actions: z.array(FrameNeedActionSchema).check(z.maxLength(4)),
  /** The chat a tap opens, as Working's `chat`; none for what the frame can't show. */
  chat: z.optional(id),
  /** The linked instance it waits on, whose badge its row shows beside that instance's name. */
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
  /** When a scheduled job next runs. */
  next: z.optional(instant),
  /**
   * A chat outside every project's key, when the frame may open its conversation at
   * `GET /api/frame/chats/:key`; tickets, project chats and crons have none. A linked instance's
   * chat has a key Visor reads there.
   */
  chat: z.optional(id),
  /** The linked instance it runs on, whose badge its row shows beside that instance's name. */
  instance: z.optional(FrameInstanceSchema),
});

/**
 * A chat's latest messages for the frame's read-only view: what the owner said, Visor's answers and
 * linked instances' reports as their markdown, which the frame draws, code blocks included, without
 * tools or anything that looks like a secret.
 */
export const FrameChatSchema = z.object({
  title: text,
  running: z.boolean(),
  /** The linked instance it's on. Voice answers only this instance's chats, so it has no Talk. */
  on: z.optional(text),
  /** That instance as its badge shows it, beside the chat's title. */
  instance: z.optional(FrameInstanceSchema),
  messages: z
    .array(
      z.object({
        id,
        from: z.enum(['owner', 'visor']),
        text: z.string().check(z.maxLength(FRAME_LIMITS.chatText)),
        /**
         * The linked instance whose report this is, drawn under its own name and badge. A report is
         * `visor` as well, so a frame from before reports reads it as one of Visor's answers.
         */
        instance: z.optional(FrameInstanceSchema),
      }),
    )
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
  /** Tomorrow's first timed event in the owner's day, for the night clock; left out when none. */
  tomorrow: z.optional(FrameEventSchema),
  todos: z.array(FrameTodoSchema).check(z.maxLength(FRAME_LIMITS.todos)),
  needs: z.array(FrameNeedSchema).check(z.maxLength(FRAME_LIMITS.needs)),
  /** All needs, when there are more than `needs` holds. */
  needsCount: z.number(),
  working: z.array(FrameWorkSchema).check(z.maxLength(FRAME_LIMITS.working)),
});

export type FrameToday = z.infer<typeof FrameTodaySchema>;

// Home: the Home Assistant entities the owner pinned for the frame, kept live by Visor.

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

/** The ways an alarm arms, from Home Assistant's alarm features. */
export const FrameArmModeSchema = z.enum(['home', 'away', 'night', 'vacation']);

/** One of a scene's entities as it is now, for the scene's sheet. */
export const FrameSceneMemberSchema = z.object({
  id,
  name: text,
  state: z.string().check(z.maxLength(100)),
});

/** A Home Assistant area a vacuum cleans by name, from Home Assistant's mapping of its rooms. */
export const FrameRoomSchema = z.object({ id, name: text });

/** A button on an entity's device the owner uses day to day, like a vacuum's saved routine. */
export const FrameRoutineSchema = z.object({ id, name: text, icon: z.optional(FrameIconSchema) });

/** A select on an entity's device, like a vacuum's mop mode, with the options it offers. */
export const FrameChoiceSchema = z.object({
  id,
  name: text,
  option: z.string(),
  options: z.array(z.string()).check(z.maxLength(20)),
});

/** What a speaker can do beyond play, pause and skip, for its view's controls. */
export const FrameMediaControlSchema = z.enum(['seek', 'volume', 'shuffle', 'repeat', 'group']);

export type FrameMediaControl = z.infer<typeof FrameMediaControlSchema>;

export const FrameEntitySchema = z.object({
  /** Home Assistant's entity id, like `light.kitchen_ceiling`. */
  id,
  kind: FrameEntityKindSchema,
  name: text,
  /**
   * The name without its device's, like "Temperature" for "Office Multisensor Temperature", when
   * Home Assistant's names give one. Cards show their own title, else this, else `name`.
   */
  shortName: z.optional(text),
  area: z.optional(id),
  /** Home Assistant's state, like `on`, `locked`, `heat` or `unavailable`. */
  state: z.string(),
  /** Locks, garage doors and alarms: every change asks first. */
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
  /** A speaker's: the album, the track's length and where it was, in seconds, and when it was there. */
  mediaAlbum: z.optional(text),
  mediaDuration: z.optional(z.number()),
  mediaPosition: z.optional(z.number()),
  mediaPositionAt: z.optional(instant),
  /** What it plays from, like "Spotify", from its app or source. */
  mediaSource: z.optional(text),
  /** Its artwork's version, to fetch it from `/api/frame/home/media-art/:id/:version`. */
  mediaArt: z.optional(z.string().check(z.regex(/^[a-z0-9]{1,40}$/))),
  /** Its volume, a percent, and whether it's muted. */
  volume: z.optional(z.number()),
  muted: z.optional(z.boolean()),
  shuffle: z.optional(z.boolean()),
  repeat: z.optional(z.enum(['off', 'all', 'one'])),
  /** The speakers playing with it, itself first when it leads, from Home Assistant's group. */
  groupMembers: z.optional(z.array(id).check(z.maxLength(20))),
  /** What a speaker's view may change, from Home Assistant's supported features. */
  mediaControls: z.optional(z.array(FrameMediaControlSchema).check(z.maxLength(8))),
  /** A cover's: whether it can stop partway, from Home Assistant's STOP feature. */
  canStop: z.optional(z.boolean()),
  /** A cover's device class, like `garage`. */
  deviceClass: z.optional(z.string()),
  /** A cover's position and tilt, 0 closed to 100 open, only when it reports and can set them. */
  position: z.optional(z.number()),
  tilt: z.optional(z.number()),
  /** A fan's speed in percent and how many speeds it has, when it sets its speed. */
  percentage: z.optional(z.number()),
  speeds: z.optional(z.int().check(z.minimum(1), z.maximum(100))),
  /** A fan's oscillation and direction, only when it reports them. */
  oscillating: z.optional(z.boolean()),
  direction: z.optional(z.enum(['forward', 'reverse'])),
  /** A lock's door, from a door sensor on its device: whether it's open. */
  doorOpen: z.optional(z.boolean()),
  /** A vacuum's or a lock's battery percent, from it or its device's battery sensor. */
  battery: z.optional(z.number()),
  /** A vacuum's suction and the levels it offers, from Home Assistant's fan speeds. */
  fanSpeed: z.optional(z.string()),
  fanSpeeds: z.optional(z.array(z.string())),
  /** The areas a vacuum cleans by name, once Home Assistant maps its rooms to areas. */
  rooms: z.optional(z.array(FrameRoomSchema).check(z.maxLength(40))),
  /** Its device's everyday buttons, like a vacuum's saved routines. */
  routines: z.optional(z.array(FrameRoutineSchema).check(z.maxLength(8))),
  /** Its device's selects with two or more options, like a vacuum's mop mode. */
  choices: z.optional(z.array(FrameChoiceSchema).check(z.maxLength(6))),
  /** A vacuum's map, when Home Assistant draws one: its version, to fetch it again when it changes. */
  mapVersion: z.optional(z.string().check(z.maxLength(80))),
  /** When its state last changed, for "On for 12 m" or "Home since 5:12 PM" on its sheet. */
  since: z.optional(instant),
  /** A switch's draw now, from its device's power sensor. */
  power: z.optional(z.object({ value: z.number(), unit: z.string().check(z.maxLength(20)) })),
  /** A scene's entities, at most 12, as they are now. */
  members: z.optional(z.array(FrameSceneMemberSchema).check(z.maxLength(12))),
  /** An alarm's ways to arm. */
  armModes: z.optional(z.array(FrameArmModeSchema).check(z.maxLength(4))),
  /** An alarm's code: digits the frame's keypad sends, or text it can't. */
  code: z.optional(z.enum(['number', 'text'])),
  /** Whether an alarm wants its code to arm as well as to disarm. */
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

export const FrameHomeSchema = z.object({
  connected: z.boolean(),
  areas: z.array(FrameAreaSchema),
  entities: z.array(FrameEntitySchema).check(z.maxLength(FRAME_LIMITS.pinned)),
});

export type FrameHome = z.infer<typeof FrameHomeSchema>;

/** The only services a frame may call, each checked against the entity's domain on the server. */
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
      /** A preset or a mode, or a fan's direction for `set_direction`. */
      mode: z.optional(z.string().check(z.maxLength(40))),
      /**
       * Where `set_cover_position` or `set_cover_tilt_position` moves a cover, 0 closed to 100 open,
       * which the server holds it to; or where a speaker's `media_seek` goes, in seconds.
       */
      position: z.optional(z.number().check(z.minimum(0), z.maximum(86_400))),
      /** A fan's speed for `set_percentage`; 0 turns it off. */
      percentage: z.optional(z.int().check(z.minimum(0), z.maximum(100))),
      /** Whether `oscillate` sets a fan swinging. */
      oscillating: z.optional(z.boolean()),
      /** The areas `clean_area` cleans, from the vacuum's rooms. */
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
      /** The volume a speaker's `volume_set` sets, a percent. */
      volume: z.optional(z.number().check(z.minimum(0), z.maximum(100))),
      /** Whether `shuffle_set` shuffles; `repeat_set` takes its repeat as `mode`. */
      shuffle: z.optional(z.boolean()),
      /** The pinned speakers `join` adds to this one's group. */
      members: z.optional(z.array(id).check(z.minLength(1), z.maxLength(20))),
      /** What `set_value` sets the part to, within its number's range. */
      value: z.optional(z.number().check(z.minimum(-10_000), z.maximum(10_000))),
      /** An alarm's code, as its keypad takes it. */
      code: z.optional(z.string().check(z.regex(/^\d{1,12}$/))),
    }),
  ),
  /** The token a `confirm` answer gave, sent back once the owner agreed. */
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

// Voice: what a Home Assistant voice satellite is doing, and what Visor heard and said.

export const FrameVoiceSchema = z.object({
  phase: z.enum(['idle', 'listening', 'thinking', 'speaking']),
  /** The satellite's name, like "Kitchen Voice". */
  satellite: z.optional(text),
  heard: z.optional(z.string().check(z.maxLength(1000))),
  reply: z.optional(z.string().check(z.maxLength(2000))),
  at: instant,
});

export type FrameVoice = z.infer<typeof FrameVoiceSchema>;

// Weather: the first Home Assistant weather entity's conditions and forecast, for the Weather tab.

/** One hour, from the current one on. */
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

/** One day, from today on in the owner's day. */
export const FrameForecastDaySchema = z.object({
  /** Local date, `YYYY-MM-DD`. */
  date: z.string(),
  high: z.number(),
  low: z.optional(z.number()),
  condition: z.string(),
  precipitation: z.optional(z.number()),
});

export type FrameForecastDay = z.infer<typeof FrameForecastDaySchema>;

/** The weather line's reading, with what the Weather tab's detail tiles show. */
export const FrameWeatherNowSchema = z.object({
  ...FrameWeatherSchema.shape,
  apparent: z.optional(z.number()),
  humidity: z.optional(z.number()),
  windSpeed: z.optional(z.number()),
  /** Degrees, where the wind comes from. */
  windBearing: z.optional(z.number()),
  windUnit: z.optional(z.string()),
  uv: z.optional(z.number()),
  /** For the full weather view, when Home Assistant's weather entity has them. */
  dewPoint: z.optional(z.number()),
  pressure: z.optional(z.number()),
  pressureUnit: z.optional(z.string()),
  visibility: z.optional(z.number()),
  visibilityUnit: z.optional(z.string()),
  /** Percent of the sky. */
  cloudCoverage: z.optional(z.number()),
});

export type FrameWeatherNow = z.infer<typeof FrameWeatherNowSchema>;

export const FrameForecastSchema = z.object({
  now: z.optional(FrameWeatherNowSchema),
  hourly: z.array(FrameForecastHourSchema).check(z.maxLength(24)),
  daily: z.array(FrameForecastDaySchema).check(z.maxLength(7)),
  sunrise: z.optional(instant),
  sunset: z.optional(instant),
});

export type FrameForecast = z.infer<typeof FrameForecastSchema>;

// Photos: an Immich album or the library's newest, resized by Visor and served from
// `/api/frame/photos/:id`.

/**
 * How the frame goes through the album: in its own order, shuffled (each photo once, reshuffled
 * after the last) or random (any photo each time, never the same twice in a row). The server
 * always sends the album's order; each client shuffles or picks, and starts over on a new list.
 */
export const FramePhotoOrderSchema = z.enum(['album', 'shuffle', 'random']);

export type FramePhotoOrder = z.infer<typeof FramePhotoOrderSchema>;

/** Each order as Settings and the frame's quick controls name it. */
export const FRAME_PHOTO_ORDERS = [
  { id: 'album', label: 'In order' },
  { id: 'shuffle', label: 'Shuffled' },
  { id: 'random', label: 'Random' },
] as const satisfies readonly { id: FramePhotoOrder; label: string }[];

/**
 * Where to keep a photo when it's cropped and nothing better is known: centered across and a little
 * above the middle, where a subject usually sits.
 */
export const FRAME_PHOTO_FOCUS = [0.5, 0.4] as const satisfies readonly [number, number];

export const FramePhotosSchema = z.object({
  /** The source's name: the album's, or "Recent photos". */
  album: z.optional(text),
  /** Seconds each photo shows. */
  seconds: z.number(),
  order: FramePhotoOrderSchema,
  photos: z
    .array(
      z.object({
        id,
        /**
         * Where to keep the photo when it's cropped, as `[x, y]` shares of its width and height: its
         * faces, its subject, or `FRAME_PHOTO_FOCUS`. Absent while Visor is still looking.
         */
        focus: z.optional(z.tuple([share, share])),
      }),
    )
    .check(z.maxLength(FRAME_LIMITS.photos)),
});

export type FramePhotos = z.infer<typeof FramePhotosSchema>;

const clockTime = z.string().check(z.regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/));

/** When the frame dims to its night clock, as local 24-hour `HH:MM`; equal times mean no night. */
export const FrameNightSchema = z.object({ start: clockTime, end: clockTime });

export type FrameNight = z.infer<typeof FrameNightSchema>;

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

// Layout: how the owner arranged the frame's screens, from Settings, Frame.

/** Each screen is a 16 by 10 grid of 80 px cells on the 1280 by 800 frame. */
export const FRAME_GRID = { columns: 16, rows: 10, cell: 80 } as const;

export const FrameCardKindSchema = z.enum([
  'needs',
  'events',
  'working',
  'todos',
  'clock',
  'weather-now',
  'weather-hourly',
  'weather-daily',
  // One pinned Home Assistant entity: light, switch, fan, climate, lock, cover, media, scene, sensor.
  'entity',
  // A Home Assistant camera.
  'camera',
  // One of Beszel's systems, and the busiest containers across them all.
  'server',
  'containers',
]);

export type FrameCardKind = z.infer<typeof FrameCardKindSchema>;

/** The idle timeouts the owner can choose, in seconds; 0 is never. */
export const FRAME_IDLE_AFTER = [30, 60, 120, 300, 600, 0] as const;

export const FRAME_IDLE_AFTER_DEFAULT = 60;

export const FrameIdleAfterSchema = z.literal(FRAME_IDLE_AFTER);

export type FrameIdleAfter = (typeof FRAME_IDLE_AFTER)[number];

/** A light card's quick brightness steps when the owner hasn't chosen any. */
export const FRAME_LIGHT_STEPS = [10, 30, 50, 75, 100] as const;

/** Five whole percentages from 1 to 100, each above the last. */
export const FrameLightStepsSchema = z.array(z.int().check(z.minimum(1), z.maximum(100))).check(
  z.length(FRAME_LIGHT_STEPS.length),
  z.refine((steps) => steps.every((step, index) => index === 0 || step > (steps[index - 1] ?? 0)), {
    message: 'Brightness steps go up from left to right.',
  }),
);

/** The longest title the owner may give a tab or a card. */
export const FRAME_TITLE_MAX = 40;

/** A page holds at most this many cards. */
export const FRAME_PAGE_CARDS_MAX = 32;

/** A layout has at most this many tabs. */
export const FRAME_TABS_MAX = 6;

export const FrameCardSchema = z.object({
  /** Unique within its screen. */
  id: z.string().check(z.minLength(1), z.maxLength(64)),
  kind: FrameCardKindSchema,
  /** For entity and camera cards. */
  entity: z.optional(z.string().check(z.maxLength(200))),
  /** A server card's Beszel system, by its id. */
  system: z.optional(z.string().check(z.minLength(1), z.maxLength(64))),
  x: z.int().check(z.minimum(0), z.maximum(15)),
  y: z.int().check(z.minimum(0), z.maximum(9)),
  w: z.int().check(z.minimum(1), z.maximum(16)),
  h: z.int().check(z.minimum(1), z.maximum(10)),
  /** The owner's name for the card, instead of its entity's or kind's. */
  title: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(FRAME_TITLE_MAX))),
  /** The owner's icon for the card, instead of its kind's. */
  icon: z.optional(FrameIconSchema),
  /** A camera's: fill the frame while its doorbell rings. Unset means yes. */
  ring: z.optional(z.boolean()),
  /** A light's five quick brightness steps, ascending; unset means `FRAME_LIGHT_STEPS`. */
  steps: z.optional(FrameLightStepsSchema),
  /** A vacuum's: its start or pause, stop, dock and locate buttons instead of its routines. */
  controls: z.optional(z.boolean()),
});

export type FrameCard = z.infer<typeof FrameCardSchema>;

/** A card with every field at its longest, its title in three-byte characters, is under this as JSON. */
export const FRAME_CARD_BYTES = 1024;

/** A tab has at most this many pages. */
export const FRAME_PAGES_MAX = 5;

/** One page of a tab: a 16 by 10 grid of cards under the header. */
export const FramePageSchema = z.object({
  cards: z.array(FrameCardSchema).check(z.maxLength(FRAME_PAGE_CARDS_MAX)),
});

export type FramePage = z.infer<typeof FramePageSchema>;

export const FrameScreenSchema = z.object({
  /** `today`, `home`, `weather` or `tab-<n>`. */
  id: z.string().check(z.minLength(1), z.maxLength(40)),
  title: z.string().check(z.minLength(1), z.maxLength(FRAME_TITLE_MAX)),
  /** Home Assistant areas as chips above the cards, filtering entity cards. */
  areaChips: z.boolean(),
  /**
   * Each page's cards as one block in the middle of the space below the header and chips, when
   * they leave room. Only how the frame draws them: the cards' `x` and `y` stay as saved.
   */
  center: z.optional(z.boolean()),
  /** Drawn beside the title in the frame's tabs. */
  icon: z.optional(FrameIconSchema),
  /**
   * The tab's pages, swiped through in order; at least one. A card id is unique across the tab,
   * and an entity is on one of its pages at most.
   */
  pages: z.array(FramePageSchema).check(z.minLength(1), z.maxLength(FRAME_PAGES_MAX)),
});

export type FrameScreen = z.infer<typeof FrameScreenSchema>;

/** The kinds a card over the idle photos may be. */
export const FRAME_IDLE_KINDS = ['clock', 'weather-now', 'events', 'todos', 'needs'] as const;

/**
 * The see-through panels under the cards over the photos: how opaque the theme's background is in
 * them, in percent, and how far the photo behind them blurs, in px on the 1280 by 800 frame.
 */
export const FRAME_PANEL = {
  opacity: { min: 0, max: 100, default: 74 },
  blur: { min: 0, max: 24, default: 0 },
} as const;

export const FrameLayoutSchema = z.object({
  scale: z.enum(['compact', 'standard', 'large']),
  /**
   * Seconds without a touch before the frame goes back to the photos, or 0 for never: then the
   * dashboard stays until the photos button. Night still takes over. Unset means 60.
   */
  idleAfter: z.optional(FrameIdleAfterSchema),
  /** The owner's icon for an area's chip, by Home Assistant area id, over Home Assistant's own. */
  areaIcons: z.optional(
    z.record(z.string().check(z.minLength(1), z.maxLength(200)), FrameIconSchema),
  ),
  /** The tabs, in order; at least one. Row 0 of every tab is the header. */
  tabs: z.array(FrameScreenSchema).check(z.minLength(1), z.maxLength(FRAME_TABS_MAX)),
  /** Cards over the idle photos (kinds clock, weather-now, events, todos, needs; anywhere on the grid). */
  idle: z.array(FrameCardSchema).check(z.maxLength(8)),
  photoFit: z.enum(['fit', 'fill']),
  /** How opaque the idle cards' panels are, in percent. Unset means 74. */
  panelOpacity: z.optional(
    z.int().check(z.minimum(FRAME_PANEL.opacity.min), z.maximum(FRAME_PANEL.opacity.max)),
  ),
  /** How far the photo behind the idle cards' panels blurs, in px. Unset means none. */
  panelBlur: z.optional(
    z.int().check(z.minimum(FRAME_PANEL.blur.min), z.maximum(FRAME_PANEL.blur.max)),
  ),
});

export type FrameLayout = z.infer<typeof FrameLayoutSchema>;

/**
 * Today's screens as grid cards: Today with Needs you, events over Working, and Todos; an empty
 * Home tab with its area chips, which the owner fills with entity cards; Weather now, hourly and
 * daily; and the clock and next events over the idle photos.
 */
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

/** What `scale` multiplies the frame's base sizes by. */
export const FRAME_SCALES = { compact: 0.85, standard: 1, large: 1.2 } as const;

// History: the last day of each numeric sensor and climate card, for the graphs larger cards draw.

export const FRAME_HISTORY = {
  hours: 24,
  /** One point per half hour. */
  points: 48,
  /** How often Visor reads it again, beside when the cards change. */
  refreshMs: 10 * 60_000,
} as const;

/** One entity's day: its unit and `[epochSeconds, value]` points, oldest first. */
export const FrameHistorySeriesSchema = z.object({
  unit: z.optional(z.string().check(z.maxLength(20))),
  points: z.array(z.tuple([z.number(), z.number()])).check(z.maxLength(FRAME_HISTORY.points)),
});

/** Keyed by entity id; an entity with no history yet is left out. */
export const FrameHistorySchema = z.record(id, FrameHistorySeriesSchema);

export type FrameHistory = z.infer<typeof FrameHistorySchema>;

/**
 * The frame's one event stream, `GET /api/frame/stream`. Each event names a section and carries all
 * of it; the server sends every section on connect and again whenever it changes.
 */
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
 * (`frame-servers.ts`), so those schemas stay out of the first paint.
 */
export const FRAME_SERVERS_EVENT = 'servers';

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

// Settings, Frame: the owner's side.

/** A new setup code: the base64url `FrameSetup`, when it lapses, and the adb command that gives it. */
export const FrameSetupCreatedSchema = z.object({
  setup: z.string(),
  expiresAt: z.number(),
  command: z.string(),
  /** The certificate authority the code trusts, as in the code. */
  ca: z.optional(z.string()),
});

export type FrameSetupCreated = z.infer<typeof FrameSetupCreatedSchema>;

export const FRAME_PHOTO_SECONDS = { min: 5, max: 3600, default: 30 } as const;

export const FRAME_NIGHT_DEFAULT: FrameNight = { start: '22:00', end: '07:00' };

/** The frame's own brightness by day, and a low backlight at night that still shows the clock. */
export const FRAME_BRIGHTNESS_DEFAULT: FrameBrightness = { night: 5 };

/** How many of the library's newest photos the Recent photos source shows. */
export const FRAME_RECENT_PHOTOS = 120;

/** The Recent photos source's name, in Settings, the frame's quick controls and the photos event. */
export const FRAME_RECENT_PHOTOS_NAME = 'Recent photos';

/** Where the frame's photos come from: one Immich album, or the library's newest photos. */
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
  /** The whole layout, which the server checks and tidies; its entity cards are what's pinned. */
  layout: z.optional(FrameLayoutSchema),
});

export type FrameSettingsUpdate = z.infer<typeof FrameSettingsUpdateSchema>;

/** An Immich album the owner can show. */
export const FrameAlbumSchema = z.object({ id, name: text, count: z.number() });

export type FrameAlbum = z.infer<typeof FrameAlbumSchema>;

/** The most albums a list of them carries. */
export const FRAME_ALBUMS_MAX = 500;

/**
 * What a frame's quick controls offer, `GET /api/frame/photo-source`: whether Immich is connected,
 * the source and order shown now, and the albums it could show instead.
 */
export const FramePhotoChoicesSchema = z.object({
  connected: z.boolean(),
  source: z.optional(FramePhotoSourceSchema),
  order: FramePhotoOrderSchema,
  albums: z.array(FrameAlbumSchema).check(z.maxLength(FRAME_ALBUMS_MAX)),
});

export type FramePhotoChoices = z.infer<typeof FramePhotoChoicesSchema>;

/** A frame's choice, `POST /api/frame/photo-source`: what it leaves out keeps its saved value. */
export const FramePhotoChoiceSchema = z.strictObject({
  source: z.optional(FramePhotoSourceSchema),
  order: z.optional(FramePhotoOrderSchema),
});

export type FramePhotoChoice = z.infer<typeof FramePhotoChoiceSchema>;

/** What the owner's picker offers: an entity the Home tab can show, or a camera. */
export const FrameEntityOptionKindSchema = z.enum([...FrameEntityKindSchema.options, 'camera']);

/** A Home Assistant entity the owner may pin, for Settings, Frame's picker. */
export const FrameEntityOptionSchema = z.object({
  id,
  kind: FrameEntityOptionKindSchema,
  name: text,
  /**
   * The name without its device's, like "Temperature" for "Office Multisensor Temperature", when
   * Home Assistant's names give one. Cards show their own title, else this, else `name`.
   */
  shortName: z.optional(text),
  area: z.optional(id),
  /** Home Assistant's state now, like `on` or `72`, for the picker to show. */
  state: z.optional(z.string().check(z.maxLength(100))),
  /** The unit a sensor's state is in, like `°F`. */
  unit: z.optional(z.string().check(z.maxLength(20))),
});

export type FrameEntityOption = z.infer<typeof FrameEntityOptionSchema>;

export const FrameEntityCatalogSchema = z.object({
  connected: z.boolean(),
  areas: z.array(FrameAreaSchema),
  entities: z.array(FrameEntityOptionSchema),
});

export type FrameEntityCatalog = z.infer<typeof FrameEntityCatalogSchema>;

/** A frame's app version, sent on its stream request, like `2.0.2`. */
export const FRAME_APP_HEADER = 'x-visor-frame-app';

/** The SHA-256 of each certificate authority the native app trusts, comma separated. */
export const FRAME_CA_HEADER = 'x-visor-frame-ca';

/** The most authorities Visor hands a frame to trust at once. */
export const FRAME_AUTHORITIES_MAX = 4;

/** The most server keys Visor hands a frame to pin at once. */
export const FRAME_KEYS_MAX = 4;

/**
 * What a frame trusts beside its pinned certificate: a certificate one of `authorities` (PEM, the one
 * behind Visor's certificate first) signed, for one of `keys`, the SHA-256 of each public key (SPKI
 * DER, lowercase hex) Visor serves its own origin with. Visor keeps that key through renewals, so a
 * renewed certificate passes, and a removed member's, from the same authority, doesn't. Public: the
 * frame fetches them over the connection it already trusts, and they're public anyway.
 */
export const FrameAuthoritiesSchema = z.object({
  authorities: z
    .array(z.string().check(z.maxLength(PEM_MAX)))
    .check(z.maxLength(FRAME_AUTHORITIES_MAX)),
  keys: z.array(z.string().check(z.regex(/^[0-9a-f]{64}$/))).check(z.maxLength(FRAME_KEYS_MAX)),
});

export type FrameAuthorities = z.infer<typeof FrameAuthoritiesSchema>;

/** What a frame tells Visor it shows, at `POST /api/frame/showing`, each time that changes. */
export const FrameShowingSchema = z.strictObject({
  /** `idle`, `night` or a tab's id. */
  screen: z.string().check(z.minLength(1), z.maxLength(40)),
});

/** The owner's name for a paired frame, from Settings, Frame. */
export const FrameRenameSchema = z.strictObject({
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(FRAME_LIMITS.deviceName)),
});

export const FrameDeviceSchema = z.object({
  id,
  name: text,
  /** The maker and model the frame sent when it paired. */
  model: z.optional(text),
  /** Its app's version, from `FRAME_APP_HEADER` on its stream. */
  app: z.optional(text),
  /** Its app's version code and signing certificate, from `FRAME_BUILD_HEADER` and `FRAME_SIGNER_HEADER`. */
  build: z.optional(z.int()),
  signer: z.optional(text),
  /**
   * What the native app trusts, from `FRAME_CA_HEADER`: Visor's certificate authority, so a new
   * certificate from it keeps working, or only the certificate it was paired with.
   */
  trust: z.optional(z.enum(['authority', 'certificate'])),
  /** The last update Visor sent it, and where that stands. */
  update: z.optional(FrameUpdateStatusSchema),
  /** Whether it has a stream open now. */
  online: z.boolean(),
  /** The screen it said it shows, while online: `idle`, `night` or a tab's id. */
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
  /** The Immich connection itself is a connector, set up under Connectors. */
  immich: z.object({
    configured: z.boolean(),
    source: z.optional(FramePhotoSourceSchema),
    /** Immich refused to say where the faces are: its key lacks `face.read`. */
    facesRefused: z.optional(z.boolean()),
    /** Immich refused to list the photos: its key lacks `asset.read`. */
    searchRefused: z.optional(z.boolean()),
  }),
  /** Home Assistant's voice satellites, which bring up the mascot on the frame when they listen. */
  voice: z.array(z.object({ name: text })),
  /** Whether LAN sharing is on, which the frame needs. */
  lan: z.boolean(),
  layout: FrameLayoutSchema,
  /** The frame app's APK Visor holds to send to frames, if the owner gave it one. */
  app: z.optional(FrameAppSchema),
});

export type FrameSettingsView = z.infer<typeof FrameSettingsViewSchema>;
