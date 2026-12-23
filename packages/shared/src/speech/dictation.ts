import * as z from 'zod/mini';

export const DictationModelIdSchema = z.enum(['tiny.en', 'base.en', 'small.en']);

export type DictationModelId = z.infer<typeof DictationModelIdSchema>;

export const DICTATION = {
  revision: '5359861c739e955e79d9a303bcbc70fb988958b1',
  defaultModel: 'base.en',
  models: [
    {
      id: 'tiny.en',
      name: 'Tiny',
      sizeLabel: '75 MB',
      detail: 'Fastest, lower accuracy',
      filename: 'ggml-tiny.en.bin',
      sha256: '921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f',
    },
    {
      id: 'base.en',
      name: 'Base',
      sizeLabel: '142 MB',
      detail: 'Fast, good accuracy',
      filename: 'ggml-base.en.bin',
      sha256: 'a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002',
    },
    {
      id: 'small.en',
      name: 'Small',
      sizeLabel: '466 MB',
      detail: 'Slower, great accuracy',
      filename: 'ggml-small.en.bin',
      sha256: 'c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d',
    },
  ],
  installPollMs: 2000,
  bars: 13,
  levelFloor: 0.08,
  turn: { pauseSeconds: 1.3, maxSeconds: 25 },
  reveal: { ms: 350, stagger: 0.4 },
} as const satisfies {
  revision: string;
  defaultModel: DictationModelId;
  models: readonly { id: DictationModelId; [field: string]: string }[];
  installPollMs: number;
  bars: number;
  levelFloor: number;
  turn: { pauseSeconds: number; maxSeconds: number };
  reveal: { ms: number; stagger: number };
};

export type DictationModel = (typeof DICTATION.models)[number];

export const dictationModel = (id: DictationModelId): DictationModel =>
  DICTATION.models.find((model) => model.id === id) ?? DICTATION.models[1];

export const dictationModelUrl = ({ filename }: DictationModel) =>
  `https://huggingface.co/ggerganov/whisper.cpp/resolve/${DICTATION.revision}/${filename}`;

export const resolveDictationModel = (
  preferred: DictationModelId,
  installed: readonly DictationModelId[],
): DictationModel | undefined =>
  installed.includes(preferred)
    ? dictationModel(preferred)
    : DICTATION.models.find((model) => installed.includes(model.id));

export const dictatedInto = (typed: string, heard: string) =>
  !typed || typed.endsWith(' ') || typed.endsWith('\n') ? typed + heard : `${typed} ${heard}`;

// oxlint-disable-next-line visor/comments -- Whisper writes sounds it hears as [BLANK_AUDIO], (cough) and the like
export const cleanTranscript = (raw: string) =>
  raw
    .replaceAll(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');

export const pushLevel = (levels: readonly number[], level: number) => [
  ...levels.slice(1),
  Math.max(DICTATION.levelFloor, level),
];

export const DictationStateSchema = z.enum(['unavailable', 'download', 'downloading', 'ready']);

export type DictationState = z.infer<typeof DictationStateSchema>;

export const DictationStatusSchema = z.object({
  model: DictationModelIdSchema,
  installed: z.array(DictationModelIdSchema),
  installing: z.array(DictationModelIdSchema),
  state: DictationStateSchema,
});

export type DictationStatus = z.infer<typeof DictationStatusSchema>;

export const DictationChoiceSchema = z.object({ model: DictationModelIdSchema });
