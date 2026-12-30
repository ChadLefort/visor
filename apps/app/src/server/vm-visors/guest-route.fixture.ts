import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { createAsks } from '~/server/vm-runs/asks';

import { createGuestRoutes } from './guest-route';
import type { ForHost } from './guest-route';

export const guestRoutes = (host: Partial<ForHost>) =>
  new Hono<ApiEnv>().route(
    '/api',
    createGuestRoutes({
      peerRuns: {
        runFor: () => Promise.reject(new Error('No run starts here.')),
        execFor: () => Promise.reject(new Error('No command runs here.')),
        bundleFor: () => Promise.reject(new Error('No run is here.')),
      },
      asks: createAsks(),
      startChat: () => Promise.reject(new Error('No chat starts here.')),
      admitTicket: () => Promise.reject(new Error('No ticket starts here.')),
      takeProjectFiles: () => Promise.reject(new Error('No project file comes here.')),
      carryOn: () => Promise.reject(new Error('No chat goes on here.')),
      runs: {
        start: () => Promise.reject(new Error('No cron runs here.')),
        send: () => Promise.reject(new Error('No cron runs here.')),
      },
      modelCalls: {
        waiting: () => [],
        read: () => '{}',
        answer: async () => undefined,
        watch: () => () => undefined,
      },
      keepModels: async () => undefined,
      keepSubagents: async () => undefined,
      keepCouncils: async () => undefined,
      memory: { keep: async () => undefined, watch: () => () => undefined },
      ...host,
    }),
  );
