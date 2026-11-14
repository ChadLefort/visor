import { run } from './tools';

/** The steps in a waveform, as Discord draws a voice message. */
const STEPS = 256;

/** 16-bit PCM WAV, as ffmpeg writes it: its length and a 256-step loudness curve. */
export const wavShape = (wav: Uint8Array) => {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let offset = 12;
  let sampleRate = 22_050;

  while (offset + 8 <= wav.byteLength) {
    const id = new TextDecoder().decode(wav.subarray(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);

    if (id === 'fmt ') sampleRate = view.getUint32(offset + 12, true);

    if (id === 'data') {
      // A copy, since a Node Buffer's slice shares its pool rather than starting a new buffer.
      const samples = new Int16Array(
        new Uint8Array(wav.subarray(offset + 8, offset + 8 + size)).buffer,
      );

      const peaks = Array.from({ length: STEPS }, (_, step) => {
        const range = samples.subarray(
          Math.floor((step * samples.length) / STEPS),
          Math.floor(((step + 1) * samples.length) / STEPS),
        );

        const peak = range.reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), 0);

        return Math.round((peak / 32_768) * 255);
      });

      return {
        seconds: samples.length / sampleRate,
        waveform: Buffer.from(peaks).toString('base64'),
      };
    }

    offset += 8 + size + (size % 2);
  }

  throw new Error('That audio has no samples.');
};

/** Any audio ffmpeg reads, as the 16 kHz mono WAV Whisper wants. */
export const toWav = (ffmpeg: string, input: string, output: string, signal?: AbortSignal) =>
  run(
    [ffmpeg, '-v', 'error', '-i', input, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', output],
    undefined,
    signal,
  );

const CODECS = {
  ogg: ['-c:a', 'libopus', '-b:a', '48k'],
  m4a: ['-c:a', 'aac', '-b:a', '96k'],
};

/** Ogg Opus for Discord's voice messages, AAC for the app's player. */
export const encode = (
  ffmpeg: string,
  input: string,
  output: string,
  format: keyof typeof CODECS,
) => run([ffmpeg, '-v', 'error', '-i', input, '-ac', '1', ...CODECS[format], output]);
