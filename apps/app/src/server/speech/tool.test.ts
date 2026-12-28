import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';

import type { Speech } from './speech';
import { createVoiceNoteExtension } from './tool';

test('a clip made in a script is refused, since the chat would never show it', async () => {
  const [tool] = createVoiceNoteExtension({} as Speech).tools ?? [];
  const api = { caller: 'tools', callId: 'script-1/0' } as unknown as ToolExecutionApi;

  await expect(tool?.execute({ text: 'Hello' }, api, BACKGROUND_CONTEXT)).rejects.toThrow(
    'call it directly',
  );
});
