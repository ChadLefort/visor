import { voiceMessage } from '@visor/shared/speech';
import { call, errorText } from '@visor/ui/api';
import { hc } from 'hono/client';
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { SpeechApp } from '~/server/speech/route';

const speech = hc<SpeechApp>('/api').speech;

type Recording = 'idle' | 'recording' | 'hearing';

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error('The recording could not be read.'));
    reader.readAsDataURL(blob);
  });

const transcribe = async (chunks: Blob[], type: string) =>
  call(speech.transcribe.$post({ json: { data: await base64(new Blob(chunks, { type })) } }));

// Records until stopped, then releases the microphone and hands over what it heard.
const startRecorder = (stream: MediaStream, onStop: (chunks: Blob[], type: string) => void) => {
  const media = new MediaRecorder(stream);
  const chunks: Blob[] = [];

  media.ondataavailable = (event) => chunks.push(event.data);
  media.onstop = () => {
    stream.getTracks().forEach((track) => track.stop());
    onStop(chunks, media.mimeType);
  };
  media.start();

  return media;
};

// Leaving mid-recording releases the microphone and drops what was said. It returns whether the
// composer has gone, for a permission prompt that's answered after it.
const useReleaseOnLeave = (recorder: RefObject<MediaRecorder | undefined>) => {
  const left = useRef(false);

  useEffect(() => {
    left.current = false;

    return () => {
      left.current = true;
    };
  }, []);

  useEffect(
    () => () => {
      const active = recorder.current;

      if (active?.state !== 'recording') return;

      active.ondataavailable = null;
      active.onstop = null;
      active.stop();
      active.stream.getTracks().forEach((track) => track.stop());
    },
    [recorder],
  );

  return left;
};

const MICROPHONE =
  'Visor can’t use the microphone. Allow it in System Settings, Privacy & Security, Microphone.';

// Sends what the recording said, and returns what went wrong if it couldn't.
const sendHeard = async (chunks: Blob[], type: string, send: (content: string) => void) => {
  try {
    const heard = await transcribe(chunks, type);

    if (!heard.text) return 'Visor didn’t catch any words. Try again a little closer to the mic.';

    send(voiceMessage(heard.text, heard.clip.id));

    return undefined;
  } catch (failure) {
    return errorText(failure);
  }
};

/** Records from the microphone until stopped, then sends it as a voice message. */
export const useVoiceInput = (send: (content: string) => void) => {
  const [state, setState] = useState<Recording>('idle');
  const [error, setError] = useState<string>();
  const recorder = useRef<MediaRecorder>(undefined);
  const starting = useRef(false);
  // Read when the recording ends, so it sends with whatever the composer holds by then.
  const latestSend = useRef(send);

  useLayoutEffect(() => {
    latestSend.current = send;
  });

  const left = useReleaseOnLeave(recorder);

  const hear = async (chunks: Blob[], type: string) => {
    setState('hearing');
    setError(await sendHeard(chunks, type, (message) => latestSend.current(message)));
    setState('idle');
  };

  const start = async () => {
    // A second tap while the browser is still asking for the mic would leave a recorder running.
    if (starting.current) return;

    starting.current = true;
    setError(undefined);

    const stream = await navigator.mediaDevices?.getUserMedia({ audio: true }).catch(() => null);

    starting.current = false;

    if (!stream) {
      setError(MICROPHONE);

      return;
    }

    if (left.current) {
      stream.getTracks().forEach((track) => track.stop());

      return;
    }

    recorder.current = startRecorder(stream, (chunks, type) => void hear(chunks, type));
    setState('recording');
  };

  return {
    state,
    error,
    toggle: () => {
      if (state === 'idle') void start();
      else if (state === 'recording') recorder.current?.stop();
    },
  };
};
