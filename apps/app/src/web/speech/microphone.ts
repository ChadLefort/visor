import { inDesktopApp } from '~/web/shared/desktop-bridge';

export type Recording = { stop: () => Promise<Blob>; discard: () => void };

export type Microphone = {
  level: () => number;
  record: () => Recording;
  close: () => void;
};

// oxlint-disable-next-line visor/comments -- browsers offer getUserMedia only in secure contexts
// The desktop app asks macOS for the microphone. A browser asks for each site, and offers it only
// on https or localhost.
export const microphoneError = () => {
  if (inDesktopApp()) {
    return 'Visor can’t use the microphone. Allow it in System Settings, Privacy & Security, Microphone.';
  }

  return window.isSecureContext
    ? 'Visor can’t use the microphone. Allow it for this site in your browser’s settings.'
    : 'Visor can’t use the microphone here. Browsers offer it only on https or localhost.';
};

const record = (stream: MediaStream): Recording => {
  const media = new MediaRecorder(stream);
  const chunks: Blob[] = [];

  media.ondataavailable = (event) => chunks.push(event.data);
  media.start();

  return {
    stop: () =>
      new Promise((resolve) => {
        media.onstop = () => resolve(new Blob(chunks, { type: media.mimeType }));
        media.stop();
      }),
    discard: () => {
      media.ondataavailable = null;
      media.onstop = null;

      if (media.state !== 'inactive') media.stop();
    },
  };
};

// oxlint-disable-next-line visor/comments -- speech peaks well under full scale, so the raw level barely moves the bars
// Loudness reads on a curve, so speech fills the bars and the room barely moves them.
const shown = (rms: number) => Math.min(1, Math.sqrt(rms) * 1.8);

export const openMicrophone = async (): Promise<Microphone | undefined> => {
  const stream = await navigator.mediaDevices?.getUserMedia({ audio: true }).catch(() => null);

  if (!stream) return undefined;

  const context = new AudioContext();
  const analyser = context.createAnalyser();
  const samples = new Float32Array(analyser.fftSize);

  context.createMediaStreamSource(stream).connect(analyser);

  return {
    level: () => {
      // oxlint-disable-next-line visor/comments -- Chromium keeps an AudioContext suspended until the page has had a press
      // It resumes once it may, or the meter would read silence and voice mode never hear a pause.
      if (context.state === 'suspended') void context.resume();

      analyser.getFloatTimeDomainData(samples);

      return shown(
        Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length),
      );
    },
    record: () => record(stream),
    close: () => {
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    },
  };
};
