import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { rexFixture } from '~/server/rex/bridge.fixture';
import { encodePathSegment } from '~/server/terminal-chat/normalize';

const SESSION_ID = '5f1c0b6e-7a2d-4c39-9e41-0d8a6b3f2c19';

export const DEMO_REX_CHAT_REPLY = 'The cake in test chamber 19 is cooling on GLaDOS.';

const transcript = (cwd: string) =>
  [
    {
      type: 'user',
      uuid: 'demo-rex-user',
      parentUuid: null,
      sessionId: SESSION_ID,
      cwd,
      timestamp: '2026-12-05T17:00:00.000Z',
      message: { role: 'user', content: 'Is the cake in test chamber 19 ready yet?' },
    },
    {
      type: 'assistant',
      uuid: 'demo-rex-reply',
      parentUuid: 'demo-rex-user',
      sessionId: SESSION_ID,
      cwd,
      timestamp: '2026-12-05T17:00:05.000Z',
      message: {
        role: 'assistant',
        model: 'claude-sonnet-5-5',
        content: [{ type: 'text', text: DEMO_REX_CHAT_REPLY }],
      },
    },
  ]
    .map((entry) => JSON.stringify(entry))
    .join('\n');

// oxlint-disable-next-line visor/comments
// The fixture's first pane runs Claude Code, with no process id, in a directory of the demo's own
// home, so its chat finds the transcript seeded there the way it finds a real one.
export const startDemoRex = async (home: string) => {
  const rex = await rexFixture();
  const cwd = join(home, 'test-chamber');
  const projects = join(home, '.claude/projects', encodePathSegment(cwd));

  await mkdir(cwd, { recursive: true });
  await mkdir(projects, { recursive: true });
  await writeFile(join(projects, `${SESSION_ID}.jsonl`), `${transcript(cwd)}\n`);
  rex.runs(rex.block, { cwd, argv0: 'claude' });

  return rex;
};
