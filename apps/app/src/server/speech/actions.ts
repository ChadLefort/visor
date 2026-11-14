import { WorkflowControlError } from '@visor/shared/responses';
import type { VoiceId } from '@visor/shared/speech';

import type { FeatureContext } from '@/server/runtime/feature-context';

import { readVoice } from './chosen-voice';
import { readListen } from './listen';
import { speakable } from './speakable';
import type { Speech } from './speech';

/** About four minutes of compressed speech, which is plenty for a message. */
const MAX_RECORDING_BYTES = 8 * 1024 * 1024;

/** Listening in the app reads more than a voice note would. */
const LISTEN_LIMIT = 4000;

// Missing tools and models are the owner's to set up, so they read as unavailable, not as a bug.
const unavailable = (error: unknown): never => {
  throw new WorkflowControlError(
    'unavailable',
    error instanceof Error ? error.message : 'Speech is not set up.',
  );
};

/** Whether the app can record and play voice, and in which voice, for the composer and replies. */
export const speechReadiness = async (speech: Speech, store: FeatureContext) => {
  const { hearing, speaking } = speech.recentStatus();

  const [listen, voice] = await Promise.all([readListen(store), readVoice(store)]);

  return { hearing, speaking, listen, voice };
};

export const createSpeechActions = (speech: Speech) => ({
  status: speech.status,
  /** A recording from the app, as base64: what was said, and the clip it's kept as. */
  transcribe: async ({ data }: { data: string }) => {
    const audio = Buffer.from(data, 'base64');

    if (!audio.length || audio.length > MAX_RECORDING_BYTES)
      throw new WorkflowControlError('invalid-request', 'Send a recording up to 8 MB.');

    return speech.hear(audio).catch((error: unknown) => unavailable(error));
  },
  /** Visor's voice reading a reply aloud in the app, as a clip to play. */
  speak: async ({ text, voice }: { text: string; voice?: VoiceId }) => {
    const spoken = speakable(text, LISTEN_LIMIT);

    if (!spoken) throw new WorkflowControlError('invalid-request', 'Send some text to read aloud.');

    return speech.speakClip(spoken, voice).catch((error: unknown) => unavailable(error));
  },
  clip: async (id: string) => {
    const clip = await speech.clip(id);

    if (!clip) throw new WorkflowControlError('invalid-request', 'That voice clip is gone.');

    return clip;
  },
  clipAudio: speech.clipAudio,
});
