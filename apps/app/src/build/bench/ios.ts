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

/** The UI tests and a Release app, on a simulator or the phone `device` names. */
export const buildIos = async (device?: string) => {
  await runIosBench(['build'], device);
};

export const measureIos = async (origin: string, device?: string, realChat?: string) => {
  const lan = device ? forwardOnLan(origin, await discoverLanAddress()) : undefined;
  const directory = await mkdtemp(join(tmpdir(), 'visor-ios-bench-'));
  const out = join(directory, 'measurements.json');

  try {
    const output = await runIosBench(
      [
        'test',
        '--server',
        lan?.origin ?? origin,
        ...(lan ? ['--header', lan.header] : []),
        '--chat',
        LONG_CHAT_TITLE,
        '--reply',
        longChatReply(LONG_CHAT_TURNS),
        '--heavy-chat',
        HEAVY_CHAT_TITLE,
        '--heavy-reply',
        heavyChatReply(HEAVY_CHAT_ROUNDS),
        '--study-chat',
        SHAPED_CHATS['long-study-chat'].title,
        '--study-reply',
        SHAPED_CHATS['long-study-chat'].end,
        '--ticket-chat',
        SHAPED_CHATS['long-ticket-chat'].title,
        '--ticket-reply',
        SHAPED_CHATS['long-ticket-chat'].end,
        ...(realChat
          ? ['--real-chat', realChatTitle(realChat), '--real-reply', REAL_CHAT_END]
          : []),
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
