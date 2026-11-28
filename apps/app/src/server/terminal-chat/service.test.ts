import { expect, test } from 'bun:test';

import type { TerminalChatSnapshot } from '@visor/shared/terminal-chat';
import { eventually } from '@visor/testing/eventually.fixture';

import { createTerminalChatService } from './service';

test('says the transcript could not be read instead of going quiet', async () => {
  const service = createTerminalChatService({
    home: () => {
      throw new Error('The home folder went away.');
    },
    openFiles: async () => [],
  });

  const snapshots: TerminalChatSnapshot[] = [];

  const stop = service.followPane(
    { paneKey: 'rex:session:block', program: 'claude', status: () => 'working' },
    (snapshot) => snapshots.push(snapshot),
  );

  try {
    await eventually(() => snapshots.length > 0);

    expect(snapshots[0]).toMatchObject({
      harness: 'claude',
      status: 'working',
      error: "Couldn't read this agent's transcript.",
    });
  } finally {
    stop();
  }
});
