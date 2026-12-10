import { RequestError } from '@visor/shared/responses';
import type { VoiceId } from '@visor/shared/speech/speech';

import type { FeatureContext } from '~/server/runtime/feature-context';

import { readVoice } from './chosen-voice';
import { readListen } from './listen';
import { speakable } from './speakable';
import type { Speech } from './speech';

/** About four minutes of compressed speech, which is plenty for a message. */
export const MAX_RECORDING_BYTES = 8 * 1024 * 1024;

export const RECORDING_TOO_LARGE = `Send a recording up to ${MAX_RECORDING_BYTES / 1024 / 1024} MB.`;

export const NOTHING_TO_SPEAK = 'Send some text to read aloud.';

/** Listening in the app reads more than a voice note would. */
const LISTEN_LIMIT = 4000;

// Missing tools and models are the owner's to set up, so they read as unavailable, not as a bug.
const unavailable = (error: unknown): never => {
  throw new RequestError(
    'unavailable',
    error instanceof Error ? error.message : 'Speech is not set up.',
  );
};

export const speechReadiness = async (speech: Speech, store: FeatureContext) => {
  const { hearing, speaking } = speech.recentStatus();

  const [listen, voice, dictation] = await Promise.all([
    readListen(store),
    readVoice(store),
    speech.dictationStatus(),
  ]);

  return { hearing, speaking, dictation: dictation.state, listen, voice };
};

export const createSpeechActions = (speech: Speech) => ({
  status: speech.status,
  dictate: async ({ data }: { data: string }) => {
    const audio = Buffer.from(data, 'base64');

    if (!audio.length || audio.length > MAX_RECORDING_BYTES) {
      throw new RequestError('invalid-request', RECORDING_TOO_LARGE);
    }

    return speech.dictate(audio).catch((error: unknown) => unavailable(error));
  },
  installDictation: speech.installDictation,
  speak: async ({ text, voice }: { text: string; voice?: VoiceId }) => {
    const spoken = speakable(text, LISTEN_LIMIT);

    if (!spoken) throw new RequestError('invalid-request', NOTHING_TO_SPEAK);

    return speech.speakClip(spoken, voice).catch((error: unknown) => unavailable(error));
  },
  clip: async (id: string) => {
    const clip = await speech.clip(id);

    if (!clip) throw new RequestError('invalid-request', 'That voice clip is gone.');

    return clip;
  },
  clipAudio: speech.clipAudio,
});
