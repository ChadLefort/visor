import { expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { eventually } from '@visor/testing/eventually.fixture';
import { Ghostty } from 'ghostty-web';

import { createTerminalInput } from './terminal-input';

const WASM = fileURLToPath(
  new URL('../../../../../node_modules/ghostty-web/ghostty-vt.wasm', import.meta.url),
);

const CURSOR_QUERY = '\u001b[6n';

test('a query in the replay is not typed into the shell, and one asked now is answered', async () => {
  const emulator = (await Ghostty.load(WASM)).createTerminal(80, 24);
  const posted: string[] = [];
  let answer: (data: string) => void = () => {};

  const input = createTerminalInput(
    {
      onData: (listener) => {
        answer = listener;

        return { dispose: () => {} };
      },
      write: (data) => {
        emulator.write(data);

        const response = emulator.readResponse();

        if (response) answer(response);
      },
    },
    async (data) => posted.push(data),
  );

  input.replay(`$ vim${CURSOR_QUERY}`);
  expect(posted).toEqual([]);

  answer('ls');
  emulator.write(CURSOR_QUERY);
  answer(emulator.readResponse() ?? '');
  await eventually(() => posted.length === 2);
  expect(posted).toEqual(['ls', '\u001b[1;6R']);
  emulator.free();
});
