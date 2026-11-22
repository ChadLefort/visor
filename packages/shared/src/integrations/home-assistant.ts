import * as z from 'zod/mini';

import { AgentSettingsSchema } from '../types';
import { WebUrlSchema, withError } from '../wire';

/** Home Assistant's voice integration posts each spoken request here, signed with its key. */
export const HOME_ASSISTANT_VOICE_PATH = '/api/home-assistant/voice';

export const HomeAssistantStatusSchema = z.object({
  connected: z.boolean(),
  location: z.optional(z.string()),
  version: z.optional(z.string()),
  error: z.optional(z.string()),
});

export type HomeAssistantStatus = z.infer<typeof HomeAssistantStatusSchema>;

/** Home's weather line: the first `weather.*` entity's temperature and condition, like `partlycloudy`. */
export const HomeWeatherSchema = z.object({
  temperature: z.number(),
  unit: z.string(),
  condition: z.string(),
});

export type HomeWeather = z.infer<typeof HomeWeatherSchema>;

/** Home Assistant's weather conditions, in words for "62° and partly cloudy". */
export const WEATHER_WORDS = {
  sunny: 'sunny',
  'clear-night': 'clear',
  partlycloudy: 'partly cloudy',
  cloudy: 'cloudy',
  fog: 'foggy',
  hail: 'hail',
  lightning: 'stormy',
  'lightning-rainy': 'stormy',
  pouring: 'pouring',
  rainy: 'rainy',
  snowy: 'snowy',
  'snowy-rainy': 'sleet',
  windy: 'windy',
  'windy-variant': 'windy',
  exceptional: 'unusual weather',
} as const;

export type WeatherCondition = keyof typeof WEATHER_WORDS;

export const isWeatherCondition = (condition: string): condition is WeatherCondition =>
  Object.hasOwn(WEATHER_WORDS, condition);

/** A condition in words, or one Home Assistant added since read as it's spelled. */
export const weatherWords = (condition: string) =>
  isWeatherCondition(condition) ? WEATHER_WORDS[condition] : condition.replaceAll('-', ' ');

/** How long a weather reading holds: the server reads Home Assistant at most this often, so Home asks no more. */
export const HOME_WEATHER_TTL_MS = 10 * 60_000;

/**
 * How Visor themes Home Assistant Voice PE light rings: the ring takes the theme's accent at
 * `brightness` percent, then stays off or glows while idle.
 */
export const VoicePeRingSchema = z.object({
  enabled: z.boolean(),
  idle: z.enum(['off', 'glow']),
  brightness: z.int().check(z.minimum(1), z.maximum(100)),
});

export type VoicePeRing = z.infer<typeof VoicePeRingSchema>;

/** Off until the owner turns it on: it changes devices in the home. 66% is the ring's own default. */
export const VOICE_PE_RING_DEFAULT: VoicePeRing = { enabled: false, idle: 'off', brightness: 66 };

/** Home Assistant as Connectors shows it: whether a token or voice key is saved, never either. */
export const HomeAssistantSettingsViewSchema = z.object({
  url: z.optional(z.string()),
  /** What its chats start on; unset means Pi's default model. */
  model: z.optional(AgentSettingsSchema),
  /** Whether its chats answer in fast mode, on models that have one. */
  fast: z.boolean(),
  tokenSet: z.boolean(),
  voiceKeySet: z.boolean(),
  voicePe: VoicePeRingSchema,
  status: z.optional(HomeAssistantStatusSchema),
  /** Where Home Assistant reaches Visor, which needs LAN sharing on. */
  address: z.optional(z.string()),
});

export type HomeAssistantSettingsView = z.infer<typeof HomeAssistantSettingsViewSchema>;

/** Everything Home Assistant needs to reach Visor, pasted once into its Visor integration. */
export const VoiceSetupSchema = z.object({ setupCode: z.string() });

export type VoiceSetup = z.infer<typeof VoiceSetupSchema>;

/** The fewest characters a Home Assistant token has, so a paste cut short is turned down. */
export const MIN_HOME_ASSISTANT_TOKEN = 20;

/**
 * What Connectors saves. Leaving the token out keeps the saved one, `removeToken` disconnects Visor
 * from the home, and a `null` model goes back to Pi's default.
 */
export const HomeAssistantUpdateSchema = z.strictObject({
  url: WebUrlSchema,
  token: z.optional(
    z.string().check(z.refine((token) => token.trim().length >= MIN_HOME_ASSISTANT_TOKEN)),
  ),
  removeToken: z.optional(z.boolean()),
  fast: z.optional(z.boolean()),
  model: z.optional(
    z.nullable(withError(AgentSettingsSchema, 'Choose a model and a thinking level.')),
  ),
  /** Leaving it out keeps the saved choices. */
  voicePe: z.optional(VoicePeRingSchema),
});

export type HomeAssistantUpdate = z.infer<typeof HomeAssistantUpdateSchema>;

/** What Home Assistant sends: what was said, or `check` while pairing to see Visor answers. */
export const VoiceRequestSchema = z.union([
  z.object({ check: z.literal(true) }),
  z.object({ text: z.string().check(z.maxLength(4096), z.trim(), z.minLength(1)) }),
]);
