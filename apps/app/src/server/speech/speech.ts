import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { DEFAULT_VOICE } from '@visor/shared/speech/speech';
import type { SpeechStatus, VoiceClip, VoiceId } from '@visor/shared/speech/speech';

import { encode, toWav, wavShape } from './audio';
import { createClips } from './clips';
import { findTools, run, scratch, TOOL_HINTS } from './tools';
import type { Tools } from './tools';
import { VOICES } from './voices';
import type { Voice, VoiceSource } from './voices';

const WHISPER_MODEL = 'whisper.bin';

const NOT_SET_UP = 'set up speech under Bot, Voice';

export type Spoken = { audio: Uint8Array<ArrayBuffer>; seconds: number; waveform: string };

const notSetUp = (what: string) => new Error(`Visor can’t ${what} yet: ${NOT_SET_UP}.`);

const hearingTools = ({ ffmpeg, whisper }: Partial<Tools>) => {
  if (!ffmpeg || !whisper) throw notSetUp('hear');

  return { ffmpeg, whisper };
};

const speakingTools = ({ ffmpeg, piper }: Partial<Tools>) => {
  if (!ffmpeg || !piper) throw notSetUp('speak');

  return { ffmpeg, piper };
};

const voiceModel = (directory: string, voice: Voice) => join(directory, `${voice.model}.onnx`);

type MachineSpeech = Omit<SpeechStatus, 'voice'>;

const machineSpeech = (directory: string, found: Partial<Tools>): MachineSpeech => {
  const whisperModel = join(directory, WHISPER_MODEL);

  const missing = [
    ...(['ffmpeg', 'whisper', 'piper'] as const)
      .filter((tool) => !found[tool])
      .map((tool) => TOOL_HINTS[tool]),
    ...(existsSync(whisperModel) ? [] : [`${WHISPER_MODEL} in ${directory}`]),
  ];

  return {
    folder: directory,
    hearing: Boolean(found.ffmpeg && found.whisper && existsSync(whisperModel)),
    speaking: Boolean(found.ffmpeg && found.piper),
    voices: Object.values(VOICES).map((voice) => ({
      id: voice.id,
      name: voice.name,
      description: voice.description,
      sample: voice.sample,
      installed: existsSync(voiceModel(directory, voice)),
    })),
    missing,
  };
};

const fetchFile = async (download: typeof fetch, file: VoiceSource['model'], path: string) => {
  const name = file.url.split('/').at(-1);
  const response = await download(file.url, { signal: AbortSignal.timeout(300_000) });

  if (!response.ok) throw new Error(`Couldn't download ${name}.`);

  const bytes = new Uint8Array(await response.arrayBuffer());
  const part = `${path}.${randomUUID()}.part`;

  await Bun.write(part, bytes);

  if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
    await rm(part, { force: true });

    throw new Error(`${name} didn't match its published checksum, so Visor deleted it.`);
  }

  await rename(part, path);
};

const installVoice = async (download: typeof fetch, source: VoiceSource, model: string) => {
  if (existsSync(model)) return;

  await mkdir(dirname(model), { recursive: true });
  await fetchFile(download, source.config, `${model}.json`);
  await fetchFile(download, source.model, model);
};

const transcribe = async (
  found: Pick<Tools, 'ffmpeg' | 'whisper'>,
  whisperModel: string,
  dir: string,
  audio: Uint8Array,
  signal?: AbortSignal,
) => {
  const wav = join(dir, 'speech.wav');

  await Bun.write(join(dir, 'input'), audio);
  await toWav(found.ffmpeg, join(dir, 'input'), wav, signal);
  await encode(found.ffmpeg, wav, join(dir, 'clip.m4a'), 'm4a');

  const said = await run(
    [found.whisper, '-m', whisperModel, '-f', wav, '-nt', '-np', '-l', 'en'],
    undefined,
    signal,
  );

  const clip = { id: randomUUID().replaceAll('-', ''), ...wavShape(await Bun.file(wav).bytes()) };

  return {
    text: said.replaceAll(/\s+/g, ' ').trim(),
    clip,
    recording: await Bun.file(join(dir, 'clip.m4a')).bytes(),
  };
};

const synthesize = (
  found: Pick<Tools, 'ffmpeg' | 'piper'>,
  model: string,
  text: string,
  format: 'ogg' | 'm4a',
) =>
  scratch(async (dir): Promise<Spoken> => {
    const voiced = join(dir, 'voiced.wav');

    await run([found.piper, '-m', model, '-c', `${model}.json`, '-f', voiced], text);
    await encode(found.ffmpeg, voiced, join(dir, `speech.${format}`), format);

    return {
      audio: await Bun.file(join(dir, `speech.${format}`)).bytes(),
      ...wavShape(await Bun.file(voiced).bytes()),
    };
  });

const RECHECK_MS = 60_000;

const toolFinder = (given: Partial<Tools> | undefined) => {
  let found: { tools: Partial<Tools>; at: number } | undefined;

  return () => {
    if (given) return given;

    if (!found || Date.now() - found.at > RECHECK_MS) {
      found = { tools: findTools(), at: Date.now() };
    }

    return found.tools;
  };
};

type SpeechOptions = {
  folder: string;
  chosenVoice?: () => Promise<VoiceId>;
  tools?: Partial<Tools>;
  fetch?: typeof fetch;
  voiceSources?: Partial<Record<VoiceId, VoiceSource>>;
};

// Concurrent requests for one voice share its download; different voices download apart.
const createVoiceInstaller = (
  directory: string,
  download: typeof fetch,
  voiceSources?: Partial<Record<VoiceId, VoiceSource>>,
) => {
  const installing = new Map<VoiceId, Promise<void>>();

  return (voice: Voice) => {
    const model = voiceModel(directory, voice);
    const source = voiceSources?.[voice.id] ?? voice.source;

    const pending =
      installing.get(voice.id) ??
      installVoice(download, source, model).finally(() => installing.delete(voice.id));

    installing.set(voice.id, pending);

    return pending;
  };
};

const createStatusCache = (directory: string, tools: () => Partial<Tools>) => {
  let checked: { status: MachineSpeech; at: number } | undefined;

  const check = () => {
    checked = { status: machineSpeech(directory, tools()), at: Date.now() };

    return checked.status;
  };

  return {
    check,
    recent: () => (checked && Date.now() - checked.at <= RECHECK_MS ? checked.status : check()),
    invalidate: () => {
      checked = undefined;
    },
  };
};

export const createSpeech = (options: SpeechOptions) => {
  const { folder: directory, chosenVoice = async () => DEFAULT_VOICE } = options;
  const tools = toolFinder(options.tools);
  const clips = createClips(join(directory, 'clips'));
  const whisperModel = join(directory, WHISPER_MODEL);
  const statusCache = createStatusCache(directory, tools);
  const install = createVoiceInstaller(directory, options.fetch ?? fetch, options.voiceSources);

  const hear = (audio: Uint8Array, signal?: AbortSignal) =>
    scratch(async (dir) => {
      const found = hearingTools(tools());
      const { text, clip, recording } = await transcribe(found, whisperModel, dir, audio, signal);

      return { text, clip: await clips.save(clip, recording) };
    });

  const speak = async (text: string, format: 'ogg' | 'm4a', voice?: VoiceId): Promise<Spoken> => {
    const found = speakingTools(tools());
    const speaker = VOICES[voice ?? (await chosenVoice())];

    await install(speaker);
    statusCache.invalidate();

    return synthesize(found, voiceModel(directory, speaker), text, format);
  };

  const speakClip = async (text: string, voice?: VoiceId): Promise<VoiceClip> => {
    const speaker = voice ?? (await chosenVoice());
    const id = createHash('sha256').update(`${speaker}\n${text}`).digest('hex').slice(0, 32);
    const kept = await clips.read(id);

    if (kept) return kept;

    const { audio, seconds, waveform } = await speak(text, 'm4a', speaker);

    return clips.save({ id, seconds, waveform }, audio);
  };

  return {
    status: async (): Promise<SpeechStatus> => ({
      ...statusCache.check(),
      voice: await chosenVoice(),
    }),
    recentStatus: statusCache.recent,
    hear,
    speak,
    speakClip,
    clip: clips.read,
    clipAudio: clips.audio,
  };
};

export type Speech = ReturnType<typeof createSpeech>;
