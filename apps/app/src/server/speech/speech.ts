import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  DEFAULT_VOICE,
  type SpeechStatus,
  type VoiceClip,
  type VoiceId,
} from '@visor/shared/speech';

import { encode, toWav, wavShape } from './audio';
import { createClips } from './clips';
import { findTools, run, scratch, TOOL_HINTS, type Tools } from './tools';
import { type Voice, VOICES, type VoiceSource } from './voices';

/** Whisper's model in the voice folder; any ggml model works, `base.en` is quick and good. */
const WHISPER_MODEL = 'whisper.bin';

const NOT_SET_UP = 'set up speech under Bot, Voice';

export type Spoken = { audio: Uint8Array<ArrayBuffer>; seconds: number; waveform: string };

const ready = (found: Partial<Tools>, needs: (keyof Tools)[], what: string): Tools => {
  if (needs.some((tool) => !found[tool]))
    throw new Error(`Visor can’t ${what} yet: ${NOT_SET_UP}.`);

  return found as Tools;
};

const voiceModel = (folder: string, voice: Voice) => join(folder, `${voice.model}.onnx`);

/** What this Mac can do with speech, apart from which voice the owner chose. */
type MachineSpeech = Omit<SpeechStatus, 'voice'>;

const machineSpeech = (folder: string, found: Partial<Tools>): MachineSpeech => {
  const whisperModel = join(folder, WHISPER_MODEL);

  const missing = [
    ...(['ffmpeg', 'whisper', 'piper'] as const)
      .filter((tool) => !found[tool])
      .map((tool) => TOOL_HINTS[tool]),
    ...(existsSync(whisperModel) ? [] : [`${WHISPER_MODEL} in ${folder}`]),
  ];

  return {
    folder,
    hearing: Boolean(found.ffmpeg && found.whisper && existsSync(whisperModel)),
    speaking: Boolean(found.ffmpeg && found.piper),
    voices: Object.values(VOICES).map((voice) => ({
      id: voice.id,
      name: voice.name,
      description: voice.description,
      sample: voice.sample,
      installed: existsSync(voiceModel(folder, voice)),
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

  // A fresh profile has no voice folder yet.
  await mkdir(dirname(model), { recursive: true });
  await fetchFile(download, source.config, `${model}.json`);
  await fetchFile(download, source.model, model);
};

/** What was said, and the recording as a new clip with its AAC audio. */
const transcribe = async (
  found: Tools,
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
    text: said.replace(/\s+/g, ' ').trim(),
    clip,
    recording: await Bun.file(join(dir, 'clip.m4a')).bytes(),
  };
};

const synthesize = (found: Tools, model: string, text: string, format: 'ogg' | 'm4a') =>
  scratch(async (dir): Promise<Spoken> => {
    const voiced = join(dir, 'voiced.wav');

    await run([found.piper, '-m', model, '-c', `${model}.json`, '-f', voiced], text);
    await encode(found.ffmpeg, voiced, join(dir, `speech.${format}`), format);

    return {
      audio: await Bun.file(join(dir, `speech.${format}`)).bytes(),
      ...wavShape(await Bun.file(voiced).bytes()),
    };
  });

/** How long a tool or model found, or missing, stays that way for the dashboard. */
const RECHECK_MS = 60_000;

// Every dashboard read asks; installing a tool shows up within a minute.
const toolFinder = (given: Partial<Tools> | undefined) => {
  let found: { tools: Partial<Tools>; at: number } | undefined;

  return () => {
    if (given) return given;

    if (!found || Date.now() - found.at > RECHECK_MS)
      found = { tools: findTools(), at: Date.now() };

    return found.tools;
  };
};

type SpeechOptions = {
  folder: string;
  /** The voice the owner chose; without it Visor speaks as GLaDOS. */
  chosenVoice?: () => Promise<VoiceId>;
  tools?: Partial<Tools>;
  fetch?: typeof fetch;
  /** Where each voice downloads from and its checksums; tests swap in their own files. */
  voiceSources?: Partial<Record<VoiceId, VoiceSource>>;
};

// Concurrent requests for one voice share its download; different voices download apart.
const createVoiceInstaller = (
  folder: string,
  download: typeof fetch,
  voiceSources?: Partial<Record<VoiceId, VoiceSource>>,
) => {
  const installing = new Map<VoiceId, Promise<void>>();

  return (voice: Voice) => {
    const model = voiceModel(folder, voice);
    const source = voiceSources?.[voice.id] ?? voice.source;

    const pending =
      installing.get(voice.id) ??
      installVoice(download, source, model).finally(() => installing.delete(voice.id));

    installing.set(voice.id, pending);

    return pending;
  };
};

const createStatusCache = (folder: string, tools: () => Partial<Tools>) => {
  let checked: { status: MachineSpeech; at: number } | undefined;

  const check = () => {
    checked = { status: machineSpeech(folder, tools()), at: Date.now() };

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

/**
 * Hearing and speaking on this Mac: Whisper turns recordings into text and Piper reads replies
 * aloud in the owner's chosen voice. Models live in `folder`; each voice downloads there the first
 * time Visor speaks in it.
 */
export const createSpeech = (options: SpeechOptions) => {
  const { folder, chosenVoice = async () => DEFAULT_VOICE } = options;
  const tools = toolFinder(options.tools);
  const clips = createClips(join(folder, 'clips'));
  const whisperModel = join(folder, WHISPER_MODEL);
  const statusCache = createStatusCache(folder, tools);
  const install = createVoiceInstaller(folder, options.fetch ?? fetch, options.voiceSources);

  /** A voice message: what was said, and the recording kept as a clip the app can play. */
  const hear = (audio: Uint8Array, signal?: AbortSignal) =>
    scratch(async (dir) => {
      const found = ready(tools(), ['ffmpeg', 'whisper'], 'hear');
      const { text, clip, recording } = await transcribe(found, whisperModel, dir, audio, signal);

      return { text, clip: await clips.save(clip, recording) };
    });

  /** Reads `text` aloud as Ogg Opus for Discord or AAC for the app, in `voice` or the chosen one. */
  const speak = async (text: string, format: 'ogg' | 'm4a', voice?: VoiceId): Promise<Spoken> => {
    const found = ready(tools(), ['ffmpeg', 'piper'], 'speak');
    const speaker = VOICES[voice ?? (await chosenVoice())];

    await install(speaker);
    // The voice may have just downloaded.
    statusCache.invalidate();

    return synthesize(found, voiceModel(folder, speaker), text, format);
  };

  /** A spoken reply as a clip, made once per voice and wording and kept for replays. */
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
    /** Whether this Mac can hear and speak, checked at most once a minute for the dashboard. */
    recentStatus: statusCache.recent,
    hear,
    speak,
    speakClip,
    clip: clips.read,
    clipAudio: clips.audio,
  };
};

export type Speech = ReturnType<typeof createSpeech>;
