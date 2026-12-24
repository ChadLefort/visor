import * as z from 'zod/mini';

import { DictationStatusSchema } from './dictation';

export const VoiceIdSchema = z.enum(['glados', 'hal']);

export type VoiceId = z.infer<typeof VoiceIdSchema>;

export const DEFAULT_VOICE: VoiceId = 'glados';

export const VoiceInfoSchema = z.object({
  id: VoiceIdSchema,
  name: z.string(),
  description: z.string(),
  sample: z.string(),
  /** Downloaded already; otherwise it downloads the first time Visor speaks. */
  installed: z.boolean(),
});

export type VoiceInfo = z.infer<typeof VoiceInfoSchema>;

export const SpeechStatusSchema = z.object({
  folder: z.string(),
  hearing: z.boolean(),
  speaking: z.boolean(),
  voice: VoiceIdSchema,
  voices: z.array(VoiceInfoSchema),
  dictation: DictationStatusSchema,
  missing: z.array(z.string()),
});

export type SpeechStatus = z.infer<typeof SpeechStatusSchema>;

export const SPEECH_WORDS = {
  about:
    'Dictate into any message with the mic or the dictation key, or send Visor a voice message on Discord, where it answers out loud.',
  voice: 'Visor speaks as',
  voiceDownload: 'Downloads the first time Visor speaks as {name}',
  dictation: 'Dictation model',
  models: {
    downloaded: 'Downloaded',
    downloading: 'Downloading…',
    missing: 'Downloads the first time you dictate',
  },
  listen: "Listen on Visor's replies",
  listenAbout: {
    everywhere:
      'In every conversation, replies get a Listen button and a voice message gets a spoken reply.',
    command: '/voice',
    here: 'puts one conversation in voice mode: it listens, sends when you pause and reads each reply aloud.',
    mac: 'turns spoken replies on or off for one conversation.',
  },
  setup: 'Finish setting up speech',
  setupAbout:
    'Whisper hears voice messages and Piper speaks, both on this computer. Still missing:',
} as const;

export const VoiceClipSchema = z.object({
  id: z.string(),
  seconds: z.number(),
  waveform: z.string(),
});

export type VoiceClip = z.infer<typeof VoiceClipSchema>;

export const ListenInputSchema = z.object({ enabled: z.boolean() });

export const VoiceChoiceSchema = z.object({ voice: VoiceIdSchema });

export const RecordingSchema = z.object({ data: z.string() });

export const SpokenSchema = z.object({ text: z.string(), voice: z.optional(VoiceIdSchema) });

export const VOICE_MARKER = /\s*<!-- voice:([a-f0-9]{32}) -->\s*$/;

export const voiceMessage = (words: string, clip: string) =>
  `🎙️ ${words}\n\n<!-- voice:${clip} -->`;

export const parseVoiceMessage = (text: string) => {
  const match = VOICE_MARKER.exec(text);

  if (!match?.[1]) return undefined;

  return {
    clip: match[1],
    words: text
      .slice(0, match.index)
      .replace(/^🎙️\s*/u, '')
      .trim(),
  };
};
