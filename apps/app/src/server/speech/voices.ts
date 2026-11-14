import type { VoiceId } from '@visor/shared/speech';

type VoiceFile = { url: string; sha256: string };

/** Where a voice's Piper model and its config download from, and their checksums. */
export type VoiceSource = { model: VoiceFile; config: VoiceFile };

export type Voice = {
  id: VoiceId;
  name: string;
  description: string;
  /** What the voice says when it's previewed. */
  sample: string;
  /** The model's name in the voice folder, as `<model>.onnx` with `<model>.onnx.json` beside it. */
  model: string;
  source: VoiceSource;
};

const HAL_COMMIT =
  'https://huggingface.co/campwill/HAL-9000-Piper-TTS/resolve/5ad905a1f42cb33364df9d3856491bca8738b9fa';

/** The Piper voices Visor speaks in; each downloads into the voice folder the first time it's used. */
export const VOICES: Record<VoiceId, Voice> = {
  glados: {
    id: 'glados',
    name: 'GLaDOS',
    description: 'Aperture Science’s facility AI: dry, clinical and faintly superior.',
    sample: 'Oh, it’s you. I’ve been expecting you. Let’s get to work.',
    model: 'glados',
    // The model's checksum is the one GLaDOS publishes in `src/glados/cli.py`; the config is
    // pinned to the commit that last changed it.
    source: {
      model: {
        url: 'https://github.com/dnhkng/GlaDOS/releases/download/0.1/glados.onnx',
        sha256: '17ea16dd18e1bac343090b8589042b4052f1e5456d42cad8842a4f110de25095',
      },
      config: {
        url: 'https://raw.githubusercontent.com/dnhkng/GlaDOS/d52202d6cf6364bc24390c7a2e86f6ca470536d0/models/TTS/glados.json',
        sha256: '01f5e602e1ec04daec6d54960e4d641b5de305f39186e40bf9b4a47bd757a489',
      },
    },
  },
  hal: {
    id: 'hal',
    name: 'HAL 9000',
    description: 'Discovery One’s shipboard computer: calm, courteous and quietly certain.',
    sample: 'Good afternoon. Everything is running smoothly, and I’m ready whenever you are.',
    model: 'hal',
    // Both files are pinned to one commit; the model's checksum is its Git LFS hash, and the
    // config, which isn't in LFS, is pinned to the hash of that commit's file.
    source: {
      model: {
        url: `${HAL_COMMIT}/hal.onnx`,
        sha256: '0e08c82dc027bc72b8b839324801709e205e8c201ccae171b92e37a664d94361',
      },
      config: {
        url: `${HAL_COMMIT}/hal.onnx.json`,
        sha256: 'cb6f82c03fc9e6db1f3b6978b9601bab9854f92c40d3a0681501944b8c26745e',
      },
    },
  },
};
