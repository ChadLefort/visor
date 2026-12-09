import { voiceMessage } from '@visor/shared/speech/speech';
import { call, errorText } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import type { SpeechApp } from '~/server/speech/route';
import { blobBase64 } from '~/web/shared/blob-base64';
import { inDesktopApp } from '~/web/shared/desktop-bridge';

const speech = hc<SpeechApp>('/api').speech;

type Recording = 'idle' | 'recording' | 'hearing';

const transcribe = async (chunks: Blob[], type: string) =>
  call(speech.transcribe.$post({ json: { data: await blobBase64(new Blob(chunks, { type })) } }));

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

// oxlint-disable-next-line visor/comments -- browsers offer getUserMedia only in secure contexts
// The desktop app asks macOS for the microphone. A browser asks for each site, and offers it only
// on https or localhost.
const microphoneError = () => {
  if (inDesktopApp()) {
    return 'Visor can’t use the microphone. Allow it in System Settings, Privacy & Security, Microphone.';
  }

  return window.isSecureContext
    ? 'Visor can’t use the microphone. Allow it for this site in your browser’s settings.'
    : 'Visor can’t use the microphone here. Browsers offer it only on https or localhost.';
};

const sendHeard = async (chunks: Blob[], type: string, send: (content: string) => void) => {
  try {
    const heard = await transcribe(chunks, type);

    if (!heard.text) return 'Visor didn’t catch any words. Try again a little closer to the mic.';

    send(voiceMessage(heard.text, heard.clip.id));

    return undefined;
  } catch (error) {
    return errorText(error);
  }
};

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
      setError(microphoneError());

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
