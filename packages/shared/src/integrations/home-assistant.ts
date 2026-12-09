import * as z from 'zod/mini';

import { AgentSettingsSchema } from '../types';
import { WebUrlSchema, withError } from '../wire';
import { ConnectionSchema } from './connection';

export const HOME_ASSISTANT_VOICE_PATH = '/api/home-assistant/voice';

export const HOME_ASSISTANT_VOICE_KEY_PREFIX = 'vsv';

export const HOME_ASSISTANT_VOICE_REPLY_MS = 50_000;

export const HOME_ASSISTANT_FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export const HomeAssistantSetupCodeSchema = z.object({
  url: z.string().check(z.startsWith('https://')),
  key: z.string().check(z.startsWith(`${HOME_ASSISTANT_VOICE_KEY_PREFIX}_`)),
  fingerprint: z.string().check(z.regex(HOME_ASSISTANT_FINGERPRINT)),
});

export const HomeAssistantStatusSchema = z.object({
  connected: z.boolean(),
  location: z.optional(z.string()),
  version: z.optional(z.string()),
  error: z.optional(z.string()),
});

export type HomeAssistantStatus = z.infer<typeof HomeAssistantStatusSchema>;

export const HomeWeatherSchema = z.object({
  temperature: z.number(),
  unit: z.string(),
  condition: z.string(),
});

export type HomeWeather = z.infer<typeof HomeWeatherSchema>;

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

const isWeatherCondition = (condition: string): condition is WeatherCondition =>
  Object.hasOwn(WEATHER_WORDS, condition);

export const weatherWords = (condition: string) =>
  isWeatherCondition(condition) ? WEATHER_WORDS[condition] : condition.replaceAll('-', ' ');

export const HOME_WEATHER_TTL_MS = 10 * 60_000;

export const VoicePeRingSchema = z.object({
  enabled: z.boolean(),
  idle: z.enum(['off', 'glow']),
  brightness: z.int().check(z.minimum(1), z.maximum(100)),
});

export type VoicePeRing = z.infer<typeof VoicePeRingSchema>;

/** Off until the owner turns it on: it changes devices in the home. 66% is the ring's own default. */
export const VOICE_PE_RING_DEFAULT: VoicePeRing = { enabled: false, idle: 'off', brightness: 66 };

export const HomeAssistantSettingsViewSchema = z.object({
  url: z.optional(z.string()),
  model: z.optional(AgentSettingsSchema),
  fast: z.boolean(),
  tokenSet: z.boolean(),
  voiceKeySet: z.boolean(),
  voicePe: VoicePeRingSchema,
  status: z.optional(HomeAssistantStatusSchema),
  address: z.optional(z.string()),
  connection: ConnectionSchema,
});

export type HomeAssistantSettingsView = z.infer<typeof HomeAssistantSettingsViewSchema>;

export const VoiceSetupSchema = z.object({ setupCode: z.string() });

export type VoiceSetup = z.infer<typeof VoiceSetupSchema>;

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
  voicePe: z.optional(VoicePeRingSchema),
});

export type HomeAssistantUpdate = z.infer<typeof HomeAssistantUpdateSchema>;

export const VoiceRequestSchema = z.union([
  z.object({ check: z.literal(true) }),
  z.object({
    text: z.string().check(z.maxLength(4096), z.trim(), z.minLength(1)),
    spoken: z.optional(z.boolean()),
  }),
]);
