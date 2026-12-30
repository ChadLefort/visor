import { PiForkSchema } from '@visor/shared/chats/pi-handoff';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { PiForkApp } from '~/server/pi-handoff/route';

const API = '/api';
const exports = hc<PiForkApp>(API).tickets[':key']['pi-fork'];

export const piForkDownloadPath = (ticketKey: string, forkId: string) =>
  `${API}${exports[':id']['session.jsonl'].$path({
    param: { key: encodeURIComponent(ticketKey), id: encodeURIComponent(forkId) },
  })}`;

export const createPiFork = async (ticketKey: string) =>
  PiForkSchema.parse(await call(exports.$post({ param: { key: ticketKey } })));
