import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import {
  cleanTranscript,
  DICTATION,
  dictationModel,
  dictationModelUrl,
  resolveDictationModel,
} from '@visor/shared/speech/dictation';
import type { DictationModelId, DictationStatus } from '@visor/shared/speech/dictation';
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

type MachineSpeech = Omit<SpeechStatus, 'voice' | 'dictation'> & {
  dictationModels: DictationModelId[];
  dictationTools: boolean;
};

const dictationFile = (directory: string, id: DictationModelId) =>
  join(directory, 'dictation', dictationModel(id).filename);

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
    dictationModels: DICTATION.models.flatMap(({ id }) =>
      existsSync(dictationFile(directory, id)) ? [id] : [],
    ),
    dictationTools: Boolean(found.ffmpeg && found.whisper),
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
  const response = await download(file.url, { signal: AbortSignal.timeout(900_000) });

  if (!response.ok) throw new Error(`Couldn't download ${name}.`);

  const bytes = new Uint8Array(await response.arrayBuffer());

  if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
    throw new Error(`${name} didn't match its published checksum, so Visor discarded it.`);
  }

  await writeFileAtomic(path, bytes);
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

const dictate = async (
  found: Pick<Tools, 'ffmpeg' | 'whisper'>,
  model: string,
  dir: string,
  audio: Uint8Array,
) => {
  const wav = join(dir, 'speech.wav');

  await Bun.write(join(dir, 'input'), audio);
  await toWav(found.ffmpeg, join(dir, 'input'), wav);

  return cleanTranscript(
    await run([found.whisper, '-m', model, '-f', wav, '-nt', '-np', '-l', 'en']),
  );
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
  chosenVoice: () => Promise<VoiceId>;
  chosenDictation: () => Promise<DictationModelId>;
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

// oxlint-disable-next-line visor/comments -- a model can take minutes to download, longer than a proxied request lives
// Downloads run in the background, since a model can take minutes; one model downloads once.
const createDictationInstaller = (directory: string, download: typeof fetch, done: () => void) => {
  const installing = new Map<DictationModelId, Promise<void>>();

  const install = (id: DictationModelId) => {
    const path = dictationFile(directory, id);
    const model = dictationModel(id);

    const pending =
      installing.get(id) ??
      (async () => {
        if (existsSync(path)) return;

        await mkdir(dirname(path), { recursive: true });
        await fetchFile(download, { url: dictationModelUrl(model), sha256: model.sha256 }, path);
      })().finally(() => {
        installing.delete(id);
        done();
      });

    installing.set(id, pending);

    return pending;
  };

  return { install, installing: () => [...installing.keys()] };
};

const dictationState = (
  tools: boolean,
  installed: DictationModelId[],
  installing: DictationModelId[],
): DictationStatus['state'] => {
  if (!tools) return 'unavailable';

  if (installed.length) return 'ready';

  return installing.length ? 'downloading' : 'download';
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
  const { folder: directory, chosenVoice, chosenDictation } = options;
  const tools = toolFinder(options.tools);
  const clips = createClips(join(directory, 'clips'));
  const whisperModel = join(directory, WHISPER_MODEL);
  const statusCache = createStatusCache(directory, tools);
  const install = createVoiceInstaller(directory, options.fetch ?? fetch, options.voiceSources);

  const dictation = createDictationInstaller(directory, options.fetch ?? fetch, () =>
    statusCache.invalidate(),
  );

  const dictationStatus = async (): Promise<DictationStatus> => {
    const { dictationModels, dictationTools } = statusCache.recent();
    const installing = dictation.installing();

    return {
      model: await chosenDictation(),
      installed: dictationModels,
      installing,
      state: dictationState(dictationTools, dictationModels, installing),
    };
  };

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

  const listenFor = (audio: Uint8Array) =>
    scratch(async (dir) => {
      const found = hearingTools(tools());

      const using = resolveDictationModel(
        await chosenDictation(),
        statusCache.check().dictationModels,
      );

      if (!using) throw notSetUp('dictate');

      return { text: await dictate(found, dictationFile(directory, using.id), dir, audio) };
    });

  return {
    status: async (): Promise<SpeechStatus> => {
      const { folder, hearing, speaking, voices, missing } = statusCache.check();

      return {
        folder,
        hearing,
        speaking,
        voices,
        missing,
        voice: await chosenVoice(),
        dictation: await dictationStatus(),
      };
    },
    dictationStatus,
    recentStatus: statusCache.recent,
    hear,
    dictate: listenFor,
    installDictation: (id: DictationModelId) => {
      dictation.install(id).catch(() => undefined);
    },
    speak,
    speakClip,
    clip: clips.read,
    clipAudio: clips.audio,
  };
};

export type Speech = ReturnType<typeof createSpeech>;
