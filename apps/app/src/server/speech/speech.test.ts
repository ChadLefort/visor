import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { VoiceId } from '@visor/shared/speech/speech';
import { eventually } from '@visor/testing/eventually.fixture';

import { wavShape } from './audio';
import { createSpeech } from './speech';
import { VOICES } from './voices';

const cleanup: (() => Promise<void>)[] = [];

const CONFIG = '{"audio":{"sample_rate":22050}}';
const MODEL = 'model';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

const VOICE_SOURCES = {
  glados: {
    model: { url: 'https://voice.test/glados.onnx', sha256: sha256(MODEL) },
    config: { url: 'https://voice.test/glados.json', sha256: sha256(CONFIG) },
  },
  hal: {
    model: { url: 'https://voice.test/hal.onnx', sha256: sha256(MODEL) },
    config: { url: 'https://voice.test/hal.onnx.json', sha256: sha256(CONFIG) },
  },
};

afterEach(async () => {
  setSystemTime();

  for (const close of cleanup.splice(0).reverse()) await close();
});

// A second of a 22 kHz tone, loud enough to show on the waveform.
const tone = () => {
  const samples = new Int16Array(22_050).map((_, index) =>
    Math.round(Math.sin(index / 8) * 16_000),
  );

  const header = new DataView(new ArrayBuffer(44));

  const text = (offset: number, value: string) =>
    Array.from(value).forEach((char, index) => header.setUint8(offset + index, char.charCodeAt(0)));

  text(0, 'RIFF');
  header.setUint32(4, 36 + samples.byteLength, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, 22_050, true);
  header.setUint32(28, 44_100, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  text(36, 'data');
  header.setUint32(40, samples.byteLength, true);

  return new Uint8Array([...new Uint8Array(header.buffer), ...new Uint8Array(samples.buffer)]);
};

const script = async (path: string, body: string) => {
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);

  return path;
};

// Stand-ins for ffmpeg, whisper-cli and piper that log their arguments and copy audio through.
const fakeSpeech = async (voiceSources = VOICE_SOURCES, download?: typeof fetch) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-speech-test-'));
  const directory = join(root, 'voice');
  const log = join(root, 'calls.log');

  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(directory);
  await writeFile(join(root, 'tone.wav'), tone());

  const tools = {
    ffmpeg: await script(
      join(root, 'ffmpeg'),
      `echo "ffmpeg $*" >> ${log}\nfor last; do :; done\nwhile [ "$1" != "-i" ]; do shift; done\ncp "$2" "$last"`,
    ),
    whisper: await script(
      join(root, 'whisper-cli'),
      `echo "whisper $*" >> ${log}\necho "  Is it raining   out front? "`,
    ),
    piper: await script(
      join(root, 'piper'),
      `echo "piper $*" >> ${log}\ncat > ${join(root, 'spoken.txt')}\nwhile [ "$1" != "-f" ]; do shift; done\ncp ${join(root, 'tone.wav')} "$2"`,
    ),
  };

  const downloads: string[] = [];
  let chosen: VoiceId = 'glados';

  const speech = createSpeech({
    folder: directory,
    chosenVoice: async () => chosen,
    chosenDictation: async () => 'base.en',
    tools,
    fetch:
      download ??
      ((async (url: string | URL | Request) => {
        const href = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;

        downloads.push(href);

        return new Response(href.endsWith('.json') ? CONFIG : MODEL);
      }) as typeof fetch),
    voiceSources,
  });

  const choose = (voice: VoiceId) => {
    chosen = voice;
  };

  return { speech, choose, folder: directory, root, log, downloads };
};

test("Whisper hears a voice message, once it's set up, and the recording stays to play", async () => {
  const { speech, folder: directory, log } = await fakeSpeech();

  expect(await speech.status()).toMatchObject({
    hearing: false,
    missing: [`whisper.bin in ${directory}`],
  });

  await writeFile(join(directory, 'whisper.bin'), 'model');

  const { text, clip } = await speech.hear(tone());

  expect((await speech.status()).hearing).toBe(true);
  expect(text).toBe('Is it raining out front?');
  expect(clip).toMatchObject({ seconds: 1 });
  expect(await speech.clip(clip.id)).toEqual(clip);
  expect(await Bun.file(speech.clipAudio(clip.id)!).bytes()).toEqual(tone());
  expect(await readFile(log, 'utf8')).toContain('-ar 16000 -ac 1');
  expect(() => speech.clipAudio('../whisper')).toThrow();
});

test("the dashboard's status checks the disk again after a minute or the voice download", async () => {
  const { speech, folder: directory } = await fakeSpeech();

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await rm(join(directory, 'glados.onnx'), { force: true });
  expect(speech.recentStatus()).toMatchObject({ hearing: false });
  expect(speech.recentStatus().voices[0]).toMatchObject({ id: 'glados', installed: false });

  await writeFile(join(directory, 'whisper.bin'), 'model');
  expect(speech.recentStatus().hearing).toBe(false);

  setSystemTime(new Date('2026-11-01T12:01:01Z'));
  expect(speech.recentStatus().hearing).toBe(true);

  await speech.speak('Downloading.', 'ogg');
  expect(speech.recentStatus().voices[0]?.installed).toBe(true);
});

test('a spoken reply is made once and replayed from its clip', async () => {
  const { speech, log } = await fakeSpeech();
  const first = await speech.speakClip('The cake is a lie.');

  expect(await speech.speakClip('The cake is a lie.')).toEqual(first);
  expect((await readFile(log, 'utf8')).match(/^piper /gm)).toHaveLength(1);
  expect((await speech.speakClip('Science.')).id).not.toBe(first.id);
});

test('Visor speaks as GLaDOS, downloading the voice the first time', async () => {
  const { speech, folder: directory, root, log, downloads } = await fakeSpeech();

  await rm(directory, { recursive: true });

  expect(await speech.status()).toMatchObject({
    voice: 'glados',
    voices: [
      { id: 'glados', name: 'GLaDOS', installed: false },
      { id: 'hal', name: 'HAL 9000', installed: false },
    ],
  });

  const spoken = await speech.speak('You are not prepared.', 'ogg');
  const calls = await readFile(log, 'utf8');

  expect(downloads.map((url) => url.split('/').at(-1))).toEqual(['glados.json', 'glados.onnx']);
  expect((await speech.status()).voices.map(({ installed }) => installed)).toEqual([true, false]);
  expect(spoken.seconds).toBe(1);
  expect(Buffer.from(spoken.waveform, 'base64').length).toBe(256);
  expect(await readFile(join(root, 'spoken.txt'), 'utf8')).toBe('You are not prepared.');
  expect(calls).toContain('glados.onnx');
  expect(calls).toContain('-c:a libopus');

  await speech.speak('Again.', 'ogg');

  expect(downloads).toHaveLength(2);
});

test('a voice download that fails its checksum is deleted and never used', async () => {
  const {
    speech,
    folder: directory,
    log,
  } = await fakeSpeech({
    ...VOICE_SOURCES,
    glados: {
      ...VOICE_SOURCES.glados,
      model: { ...VOICE_SOURCES.glados.model, sha256: sha256('another model') },
    },
  });

  await expect(speech.speak('Hello.', 'ogg')).rejects.toThrow(
    "glados.onnx didn't match its published checksum",
  );
  expect(existsSync(join(directory, 'glados.onnx'))).toBe(false);
  expect((await speech.status()).voices[0]?.installed).toBe(false);
  expect(existsSync(log)).toBe(false);
});

test('a WAV reads as its length and a 256-step loudness curve', () => {
  const { seconds, waveform } = wavShape(tone());
  const peaks = [...Buffer.from(waveform, 'base64')];

  expect(seconds).toBe(1);
  expect(peaks).toHaveLength(256);
  expect(Math.max(...peaks)).toBeGreaterThan(100);
});

test('concurrent speech requests share one complete installation', async () => {
  const { speech, downloads } = await fakeSpeech();

  await Promise.all([speech.speak('One.', 'ogg'), speech.speak('Two.', 'm4a')]);
  expect(downloads).toHaveLength(2);
  expect((await speech.status()).voices[0]?.installed).toBe(true);
});

test('choosing HAL 9000 downloads it the first time and speaks with its model', async () => {
  const { speech, choose, folder: directory, log, downloads } = await fakeSpeech();

  choose('hal');
  await speech.speak('Good afternoon.', 'ogg');

  expect(downloads.map((url) => url.split('/').at(-1))).toEqual(['hal.onnx.json', 'hal.onnx']);
  expect(existsSync(join(directory, 'hal.onnx.json'))).toBe(true);
  expect(await readFile(log, 'utf8')).toContain(`-m ${join(directory, 'hal.onnx')}`);
  expect(await speech.status()).toMatchObject({
    voice: 'hal',
    voices: [{ installed: false }, { installed: true }],
  });
});

test("each voice keeps its own clip of a wording, so switching never replays the other's", async () => {
  const { speech, choose, log } = await fakeSpeech();
  const glados = await speech.speakClip('Hello.');

  choose('hal');

  const hal = await speech.speakClip('Hello.');

  expect(hal.id).not.toBe(glados.id);
  expect(await speech.speakClip('Hello.', 'glados')).toEqual(glados);

  choose('glados');
  expect(await speech.speakClip('Hello.')).toEqual(glados);
  expect(await speech.speakClip('Hello.', 'hal')).toEqual(hal);
  expect((await readFile(log, 'utf8')).match(/^piper /gm)).toHaveLength(2);
});

test('a preview can name a voice other than the chosen one', async () => {
  const { speech, downloads } = await fakeSpeech();

  await speech.speakClip('Preview.', 'hal');

  expect(downloads.map((url) => url.split('/').at(-1))).toEqual(['hal.onnx.json', 'hal.onnx']);
  expect((await speech.status()).voice).toBe('glados');
});

test('every voice downloads from a pinned source with a pinned checksum', () => {
  for (const voice of Object.values(VOICES)) {
    for (const file of [voice.source.model, voice.source.config]) {
      expect(file.url).toStartWith('https://');
      expect(file.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
  }
});

test('dictation downloads its model in the background and throws away one that fails its checksum', async () => {
  const gate = Promise.withResolvers<void>();
  const asked: string[] = [];

  const { speech, folder } = await fakeSpeech(VOICE_SOURCES, (async (
    url: string | URL | Request,
  ) => {
    asked.push(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url);
    await gate.promise;

    return new Response('not the model');
  }) as typeof fetch);

  expect((await speech.dictationStatus()).state).toBe('download');

  speech.installDictation('base.en');
  speech.installDictation('base.en');
  expect(await speech.dictationStatus()).toMatchObject({
    state: 'downloading',
    installing: ['base.en'],
  });

  gate.resolve();
  await eventually(async () => (await speech.dictationStatus()).installing.length === 0);

  expect(asked).toEqual([
    'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base.en.bin',
  ]);
  expect(await speech.dictationStatus()).toMatchObject({ state: 'download', installing: [] });
  expect(existsSync(join(folder, 'dictation', 'ggml-base.en.bin'))).toBe(false);
});

test('dictation hears with any installed model and keeps no recording', async () => {
  const { speech, folder, log } = await fakeSpeech();

  await expect(speech.dictate(tone())).rejects.toThrow('set up speech');

  await mkdir(join(folder, 'dictation'));
  await writeFile(join(folder, 'dictation', 'ggml-tiny.en.bin'), 'model');

  expect(await speech.dictate(tone())).toEqual({ text: 'Is it raining out front?' });
  expect(await speech.dictationStatus()).toMatchObject({ state: 'ready', installed: ['tiny.en'] });
  expect(await readFile(log, 'utf8')).toContain(join(folder, 'dictation', 'ggml-tiny.en.bin'));
  expect(existsSync(join(folder, 'clips'))).toBe(false);
});

test("dictation is unavailable without Whisper's tools", async () => {
  const speech = createSpeech({
    folder: await mkdtemp(join(tmpdir(), 'visor-speech-test-')),
    chosenVoice: async () => 'glados',
    chosenDictation: async () => 'base.en',
    tools: {},
  });

  expect((await speech.dictationStatus()).state).toBe('unavailable');
});
