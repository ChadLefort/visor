import { expect, test } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { createRexBridge } from '~/server/rex/bridge';
import { createTerminalChatService } from '~/server/terminal-chat/service';

import { startDemoRex } from './rex';

test("the fixture Rex's Claude Code pane chats from the demo's own home", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'demo-rex-')));
  const replies: string[] = [];

  try {
    await using rex = await startDemoRex(home);

    const bridge = createRexBridge(rex.socket);
    const { sessions } = await bridge.sessions();
    const pane = sessions[0]?.windows[0]?.panes.find(({ id }) => id === rex.block);
    const info = await bridge.paneInfo(rex.session, rex.block);

    expect(pane?.chatHarness).toBe('claude');

    const stop = createTerminalChatService({ env: { HOME: home }, debounceMs: 5 }).followPane(
      { paneKey: pane?.paneKey ?? '', program: info.program, cwd: info.cwd },
      ({ messages }) => replies.push(...messages.map(({ text }) => text)),
    );

    try {
      await eventually(() => replies.includes('The cake in test chamber 19 is cooling on GLaDOS.'));
    } finally {
      stop();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
