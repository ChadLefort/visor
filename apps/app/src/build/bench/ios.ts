import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HEAVY_CHAT_ROUNDS, HEAVY_CHAT_TITLE, heavyChatReply } from '~/demo/heavy-chat/history';
import { LONG_CHAT_TITLE, LONG_CHAT_TURNS, longChatReply } from '~/demo/long-chat';
import { REAL_CHAT_END, realChatTitle } from '~/demo/real-chat/export-format';
import { SHAPED_CHATS } from '~/demo/shaped-chat/scenarios';
import { discoverLanAddress } from '~/server/sharing/lan-address';

import { root } from './build';
import { iosMetrics } from './ios-metrics';
import { forwardOnLan } from './lan-forward';
import { runChild } from './process';

const runIosBench = (args: string[], device: string | undefined) =>
  runChild(
    'The iPhone bench',
    [
      process.execPath,
      'run',
      '--cwd',
      '../..',
      'ios:bench',
      ...args,
      ...(device ? ['--device', device] : []),
    ],
    { cwd: root, env: process.env },
  );

export const buildIos = async (device?: string) => {
  await runIosBench(['build'], device);
};

export const measureIos = async (origin: string, device?: string, realChat?: string) => {
  const lan = device ? forwardOnLan(origin, await discoverLanAddress()) : undefined;
  const directory = await mkdtemp(join(tmpdir(), 'visor-ios-bench-'));
  const chats = join(directory, 'chats.json');
  const out = join(directory, 'measurements.json');

  try {
    await Bun.write(
      chats,
      JSON.stringify({
        CHAT: LONG_CHAT_TITLE,
        REPLY: longChatReply(LONG_CHAT_TURNS),
        HEAVY_CHAT: HEAVY_CHAT_TITLE,
        HEAVY_REPLY: heavyChatReply(HEAVY_CHAT_ROUNDS),
        STUDY_CHAT: SHAPED_CHATS['long-study-chat'].title,
        STUDY_REPLY: SHAPED_CHATS['long-study-chat'].end,
        TICKET_CHAT: SHAPED_CHATS['long-ticket-chat'].title,
        TICKET_REPLY: SHAPED_CHATS['long-ticket-chat'].end,
        ...(realChat && { REAL_CHAT: realChatTitle(realChat), REAL_REPLY: REAL_CHAT_END }),
      }),
    );

    const output = await runIosBench(
      [
        'test',
        '--server',
        lan?.origin ?? origin,
        ...(lan ? ['--header', lan.header] : []),
        '--chats',
        chats,
        '--out',
        out,
      ],
      device,
    );

    if (!(await Bun.file(out).exists())) {
      throw new Error(`The iPhone bench wrote no measurements:\n${output.slice(-2000)}`);
    }

    return iosMetrics(await Bun.file(out).json(), realChat);
  } finally {
    await lan?.stop();
    await rm(directory, { recursive: true, force: true });
  }
};
