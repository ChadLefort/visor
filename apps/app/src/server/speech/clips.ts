import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { UPLOAD_ID } from '@visor/shared/composer/uploads';
import { VoiceClipSchema } from '@visor/shared/speech/speech';
import type { VoiceClip } from '@visor/shared/speech/speech';

/**
 * Voice messages and Visor's spoken replies, kept as AAC with their length and waveform so the app
 * can draw them before playing. Recordings keep their own id; replies are named for their words.
 */
export const createClips = (directory: string) => {
  const path = (id: string, extension: 'm4a' | 'json') => {
    if (!UPLOAD_ID.test(id)) throw new Error('That voice clip doesn’t exist.');

    return join(directory, `${id}.${extension}`);
  };

  return {
    save: async (clip: VoiceClip, audio: Uint8Array) => {
      await mkdir(directory, { recursive: true });
      await Bun.write(path(clip.id, 'm4a'), audio);
      await Bun.write(path(clip.id, 'json'), JSON.stringify(clip));

      return clip;
    },
    read: async (id: string) => {
      const stored = VoiceClipSchema.safeParse(
        JSON.parse(
          await Bun.file(path(id, 'json'))
            .text()
            .catch(
              () =>
                /* A missing or unreadable clip manifest fails schema validation below. */ 'null',
            ),
        ),
      );

      return stored.success ? stored.data : undefined;
    },
    audio: (id: string) => {
      const file = path(id, 'm4a');

      return existsSync(file) ? file : undefined;
    },
  };
};
