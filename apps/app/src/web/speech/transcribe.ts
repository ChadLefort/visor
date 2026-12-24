import { DICTATION } from '@visor/shared/speech/dictation';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { SpeechApp } from '~/server/speech/route';
import { blobBase64 } from '~/web/shared/blob-base64';

const speech = hc<SpeechApp>('/api').speech;

const NOT_SET_UP = 'Dictation needs whisper-cli and ffmpeg. Set up speech under Bot, Voice.';
const NO_MODEL = 'Whisper’s model didn’t download. Try again, or pick another under Bot, Voice.';

const modelReady = async (onWaiting: (waiting: boolean) => void) => {
  let asked = false;
  let waited = false;

  for (;;) {
    const { dictation } = await call(speech.$get());

    if (dictation.state === 'ready') {
      if (waited) onWaiting(false);

      return;
    }

    if (dictation.state === 'unavailable') throw new Error(NOT_SET_UP);

    waited = true;
    onWaiting(true);

    if (dictation.state === 'download') {
      if (asked) throw new Error(NO_MODEL);

      asked = true;
      await call(speech.dictation.install.$post({ json: { model: dictation.model } }));
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, DICTATION.installPollMs);
    });
  }
};

export const transcribe = async (audio: Blob, onWaiting: (waiting: boolean) => void = () => {}) => {
  await modelReady(onWaiting);

  return (await call(speech.dictate.$post({ json: { data: await blobBase64(audio) } }))).text;
};
