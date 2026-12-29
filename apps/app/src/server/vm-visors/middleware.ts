import { isInVm } from '@visor/shared/vms/in-vm';
import { defineMiddleware } from 'hono/handler';
import * as z from 'zod/mini';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { readBody } from '~/lib/http/response.server';
import { MAX_SAVE_BYTES } from '~/server/code/route';

import type { VmVisors } from './service';

type Visors = Pick<VmVisors, 'holds' | 'forward'>;

export const vmChats = (
  visors: Visors & { tickets: Pick<VmVisors['tickets'], 'readsChecks'> },
  param: 'key' | 'id' = 'key',
) =>
  defineMiddleware<ApiEnv>(async (c, next) => {
    const key = c.req.param(param) ?? '';

    if ((await visors.holds(key)) && !(await visors.tickets.readsChecks(c.req.raw, key))) {
      return visors.forward(c.req.raw, key);
    }

    await next();
  });

const NamedSchema = z.object({ key: z.string() });

export const vmChatsInBody = (visors: Visors) =>
  defineMiddleware<ApiEnv>(async (c, next) => {
    const named = NamedSchema.safeParse(await readBody(c.req.raw.clone()));

    if (named.success && (await visors.holds(named.data.key))) {
      return visors.forward(c.req.raw, named.data.key);
    }

    await next();
  });

const PlacedSchema = z.object({ folder: z.string() });

const directoryIn = async (request: Request) =>
  PlacedSchema.safeParse(await readBody(request.clone(), MAX_SAVE_BYTES)).data?.folder;

export const vmCode = (visors: Pick<VmVisors, 'holds' | 'forward' | 'forwardIn' | 'keys'>) =>
  defineMiddleware<ApiEnv>(async (c, next) => {
    if (!(await visors.keys()).length) return next();

    const { key, folder } = c.req.query();

    if (key && (await visors.holds(key))) return visors.forward(c.req.raw, key);

    const directory =
      folder ?? (c.req.method === 'POST' && !key ? await directoryIn(c.req.raw) : undefined);

    if (directory && isInVm(directory)) return visors.forwardIn(c.req.raw, directory);

    return next();
  });
