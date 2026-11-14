import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';
import * as z from 'zod';

import type { DesktopNotificationPermission } from '../src/desktop/interactions';
import { openSettingsPane } from './mac-permissions';

// What notifier.m prints, a line of JSON at a time.
const HelperLineSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('click'), id: z.string() }),
  z.object({
    type: z.enum(['permission', 'status']),
    permission: z.enum(['granted', 'denied', 'not-requested', 'unavailable']),
  }),
]);

type PermissionAnswer = (permission: DesktopNotificationPermission) => void;

type Answers = Record<'permission' | 'status', PermissionAnswer[]>;

const receiveLine = (line: string, onClick: (id: string) => void, answers: Answers) => {
  let message: unknown;

  try {
    message = JSON.parse(line);
  } catch {
    // Malformed notification-helper output cannot dispatch a desktop action.

    return;
  }

  const parsed = HelperLineSchema.safeParse(message);

  if (!parsed.success) return;

  if (parsed.data.type === 'click') onClick(parsed.data.id);
  else answers[parsed.data.type].shift()?.(parsed.data.permission);
};

const readHelper = async (
  stdout: ReadableStream<Uint8Array<ArrayBuffer>>,
  receive: (line: string) => void,
  answers: Answers,
) => {
  const reader = stdout.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';

  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    const lines = (pending + chunk.value).split('\n');

    pending = lines.pop() ?? '';
    lines.forEach(receive);
  }

  // Anyone still waiting gets an answer when the helper goes away.
  for (const list of Object.values(answers)) {
    for (const answer of list.splice(0)) answer('unavailable');
  }
};

const askPermission = (
  answers: PermissionAnswer[],
  send: (message: object) => void,
  type: 'request' | 'status',
) =>
  new Promise<DesktopNotificationPermission>((resolve) => {
    // The answer waits on the owner reading the system prompt.
    const timer = setTimeout(
      () => {
        answers.splice(answers.indexOf(answer), 1);
        resolve('unavailable');
      },
      type === 'request' ? 120_000 : 5000,
    );

    const answer = (permission: DesktopNotificationPermission) => {
      clearTimeout(timer);
      resolve(permission);
    };

    answers.push(answer);
    send({ type });
  });

/** Clickable macOS notifications through the notifier helper, which carries the app's signature. */
export const loadDesktopNotifications = (
  onClick: (id: string) => void,
  // Beside the app's Bun, which runs this host.
  helperPath = join(dirname(process.execPath), DESKTOP_RUNTIME.helpers.notifier),
  openSettings = () => openSettingsPane('notifications'),
) => {
  if (process.platform !== 'darwin' || !existsSync(helperPath)) return;

  const helper = Bun.spawn([helperPath], { stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' });
  const answers: Answers = { permission: [], status: [] };
  let ended = false;

  const send = (message: object) => {
    try {
      helper.stdin.write(`${JSON.stringify(message)}\n`);
      void helper.stdin.flush();
    } catch {
      // A helper that exited leaves notifications off; the in-app list still works.
    }
  };

  void readHelper(helper.stdout, (line) => receiveLine(line, onClick, answers), answers).finally(
    () => {
      ended = true;
    },
  );

  return {
    notify: (notification: { id: string; title: string; body: string }) =>
      send({ type: 'notify', ...notification }),
    // Once the helper is gone nobody can answer, so asking doesn't wait out the timeout.
    requestPermission: async () => {
      if (ended) return 'unavailable' as const;

      const permission = await askPermission(answers.permission, send, 'request');

      if (permission === 'denied') await openSettings();

      return permission;
    },
    permission: () =>
      ended
        ? Promise.resolve('unavailable' as const)
        : askPermission(answers.status, send, 'status'),
    requestNetwork: () => {
      if (ended) throw new Error('The macOS helper is unavailable. Reopen Visor and try again.');

      send({ type: 'network' });
    },
    dismiss: (id: string) => send({ type: 'dismiss', id }),
    stop: () => helper.kill(),
  };
};
