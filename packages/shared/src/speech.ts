import * as z from 'zod/mini';

/** The Piper voices Visor can speak in. */
export const VoiceIdSchema = z.enum(['glados', 'hal']);

export type VoiceId = z.infer<typeof VoiceIdSchema>;

export const DEFAULT_VOICE: VoiceId = 'glados';

export const VoiceInfoSchema = z.object({
  id: VoiceIdSchema,
  name: z.string(),
  description: z.string(),
  /** What the voice says when it's previewed. */
  sample: z.string(),
  /** Downloaded already; otherwise it downloads the first time Visor speaks. */
  installed: z.boolean(),
});

export type VoiceInfo = z.infer<typeof VoiceInfoSchema>;

/** What Visor can do with speech here, and what's missing for the rest. */
export const SpeechStatusSchema = z.object({
  folder: z.string(),
  /** Whisper is set up, so recordings and voice messages become text. */
  hearing: z.boolean(),
  /** Piper is set up, so Visor can read replies aloud. */
  speaking: z.boolean(),
  /** The voice the owner chose, which every reply, voice note and Discord answer speaks in. */
  voice: VoiceIdSchema,
  voices: z.array(VoiceInfoSchema),
  missing: z.array(z.string()),
});

export type SpeechStatus = z.infer<typeof SpeechStatusSchema>;

/** A voice message or a spoken reply: its length and a 256-step waveform, base64. */
export const VoiceClipSchema = z.object({
  id: z.string(),
  seconds: z.number(),
  waveform: z.string(),
});

export type VoiceClip = z.infer<typeof VoiceClipSchema>;

/** Whether Listen reads replies aloud as they arrive. */
export const ListenInputSchema = z.object({ enabled: z.boolean() });

/** The voice Visor speaks in. */
export const VoiceChoiceSchema = z.object({ voice: VoiceIdSchema });

/** A recording from the app, as base64, to hear. */
export const RecordingSchema = z.object({ data: z.string() });

/** A reply for Visor's voice to read aloud, in the chosen voice unless it names another. */
export const SpokenSchema = z.object({ text: z.string(), voice: z.optional(VoiceIdSchema) });

/** The marker after a voice message's words, which names its clip. */
export const VOICE_MARKER = /\s*<!-- voice:([a-f0-9]{32}) -->\s*$/;

/** A voice message as chat text: what was said, then a marker the app plays it from. */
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
