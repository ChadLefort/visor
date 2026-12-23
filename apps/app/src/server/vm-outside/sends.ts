import { randomUUID } from 'node:crypto';

import { RequestError } from '@visor/shared/responses';

const WINDOW_MS = 10 * 60_000;

export const MOST_SENDS = 20;

const TOO_MANY = `This VM has started ${MOST_SENDS} pieces of work outside it in ten minutes, which is the most it can. Try again in a few minutes.`;

export const createSendLimit = (now = Date.now) => {
  const sent = new Map<string, Map<string, number>>();

  return {
    count: (vm: string, id: string) => {
      const recent = new Map([...(sent.get(vm) ?? [])].filter(([, at]) => now() - at < WINDOW_MS));

      if (!recent.has(id)) {
        if (recent.size >= MOST_SENDS) throw new RequestError('invalid-request', TOO_MANY);

        recent.set(id, now());
      }

      sent.set(vm, recent);
    },
    startAfresh: (vm: string, work: string) => {
      const all = [...(sent.get(vm) ?? [])];

      sent.set(
        vm,
        new Map(all.map(([id, at]) => [id.startsWith(work) ? `${id} ${randomUUID()}` : id, at])),
      );
    },
  };
};
