import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DashboardSchema } from '@visor/shared/home/dashboard';

import { HEAVY_CHAT_TITLE } from '~/demo/heavy-chat/history';
import { LONG_CHAT_TITLE } from '~/demo/long-chat';
import { SHAPED_CHATS } from '~/demo/shaped-chat/scenarios';

import { root } from '../build';
import { runChild } from '../process';
import { pageHeaders } from '../server';

const runMacBench = (args: string[]) =>
  runChild('The Mac bench', [process.execPath, 'run', '--cwd', '../..', 'mac:bench', ...args], {
    cwd: root,
    env: process.env,
  });

export const buildMac = async () => {
  await runMacBench(['build']);
};

// The two shaped chats told in the shape of the owner's heaviest ticket runs, under their readings' names.
const SHAPED = {
  'handoff ticket chat': SHAPED_CHATS['handoff-ticket-chat'].title,
  'design ticket chat': SHAPED_CHATS['design-ticket-chat'].title,
};

export const chatKey = async (origin: string, title: string) => {
  const response = await fetch(`${origin}/api/dashboard`, { headers: pageHeaders(origin) });

  if (!response.ok) throw new Error(`GET /api/dashboard answered ${response.status}.`);

  const { tickets, chats = [] } = DashboardSchema.parse(await response.json());
  const key = [...tickets, ...chats].find(({ summary }) => summary === title)?.key;

  if (!key) throw new Error(`The demo has no chat named ${title}.`);

  return key;
};

// Two chats over the terminal and Code, as -openPanes lays them out: the design chat focused, where
// the steps scroll and type, while the handoff chat streams.
const busyLayout = async (origin: string) => {
  const design = await chatKey(origin, SHAPED['design ticket chat']);
  const handoff = await chatKey(origin, SHAPED['handoff ticket chat']);

  return {
    layout: `row(column(/chat/${design}*@0.55,/chat/${handoff})@0.6,column(terminal:sample,code))`,
    stream: handoff,
  };
};

/** What the Mac bench measured against the demo at `origin`, as it wrote it. */
export const runMac = async (origin: string, scenarios?: string[]): Promise<unknown> => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-mac-bench-'));
  const out = join(directory, 'measurements.json');
  const busy = await busyLayout(origin);

  try {
    const output = await runMacBench([
      'test',
      '--server',
      origin,
      '--chat',
      LONG_CHAT_TITLE,
      '--heavy-chat',
      HEAVY_CHAT_TITLE,
      '--shaped',
      Object.entries(SHAPED).flat().join('|'),
      '--busy-layout',
      busy.layout,
      '--busy-stream',
      busy.stream,
      '--out',
      out,
      ...(scenarios ? ['--scenarios', scenarios.join(',')] : []),
    ]);

    if (!(await Bun.file(out).exists())) {
      throw new Error(`The Mac bench wrote no measurements:\n${output.slice(-2000)}`);
    }

    return await Bun.file(out).json();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};
