import {
  PiForkCommandSchema,
  PiForkPreparationSchema,
  PiForkResultSchema,
} from '@visor/shared/chats/pi-handoff';
import type { PiForkInput } from '@visor/shared/chats/pi-handoff';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { PiForkApp } from '~/server/pi-handoff/route';

const API = '/api';
const exports = hc<PiForkApp>(API).tickets[':key']['pi-fork'];

export const piForkDownloadPath = (ticketKey: string, forkId: string) =>
  `${API}${exports[':id']['session.jsonl'].$path({
    param: { key: encodeURIComponent(ticketKey), id: encodeURIComponent(forkId) },
  })}`;

export const readPiForkPreparation = async (ticketKey: string) =>
  PiForkPreparationSchema.parse(await call(exports.$get({ param: { key: ticketKey } })));

export const createPiFork = async (ticketKey: string, input: PiForkInput) =>
  PiForkResultSchema.parse(await call(exports.$post({ param: { key: ticketKey }, json: input })));

export const readPiForkCommand = async (ticketKey: string, forkId: string) =>
  PiForkCommandSchema.parse(
    await call(
      exports[':id'].command.$get({
        param: { key: ticketKey, id: forkId },
      }),
    ),
  );
