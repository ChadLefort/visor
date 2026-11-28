import {
  CarryOnRunSchema,
  CombineRunsSchema,
  EditSplitSchema,
  MoveRunSchema,
} from '@visor/shared/orchestration';
import { Hono } from 'hono';
import * as z from 'zod';

import { type ApiEnv, jsonBody, paramOf } from '~/lib/http/middleware.server';
import { TICKET } from '~/server/conversations/paths';
import type { Application } from '~/server/runtime/application.ts';

const RUN = `${TICKET}/runs/:run` as const;

const run = paramOf(z.object({ key: z.string(), run: z.string().min(1).max(200) }));

/**
 * The owner's hand on a conversation's split: change the parts before Start, press Start, carry
 * a chat's run on or combine its runs, and stop a run. Starting again starts nothing twice.
 */
export const createSplitRoutes = (app: Pick<Application, 'split'>) =>
  new Hono<ApiEnv>()
    .post(
      `${TICKET}/split`,
      jsonBody(EditSplitSchema, { message: 'Give each part a title and a brief.' }),
      async (c) =>
        c.json({ split: await app.split.editSplit(c.req.param('key'), c.req.valid('json')) }),
    )
    // Start names the lines the owner saw, so a proposal made since then isn't started unseen.
    .post(
      `${TICKET}/split/start`,
      jsonBody(EditSplitSchema, { message: 'Send the parts you are starting.' }),
      async (c) =>
        c.json({
          split: await app.split.startSplit(c.req.param('key'), c.req.valid('json').lines),
        }),
    )
    // A chat's runs that handed back: one goes further, or several stack in one more run.
    .post(
      `${TICKET}/split/combine`,
      jsonBody(CombineRunsSchema, { message: 'Pick two runs or more to combine.' }),
      async (c) =>
        c.json({ split: await app.split.combineRuns(c.req.param('key'), c.req.valid('json')) }),
    )
    .post(
      `${RUN}/carry-on`,
      run,
      jsonBody(CarryOnRunSchema, { message: 'Choose the stage to carry on to.' }),
      async (c) => {
        const { key, run: name } = c.req.valid('param');

        return c.json({
          split: await app.split.carryOnRun(key, name, c.req.valid('json').stage),
        });
      },
    )
    .post(`${RUN}/stop`, run, async (c) => {
      const { key, run: name } = c.req.valid('param');

      return c.json({ split: await app.split.stopRun(key, name) });
    })
    // Moves a run to another linked instance, or back here by this instance's own address.
    .post(
      `${RUN}/move`,
      run,
      jsonBody(MoveRunSchema, { message: 'Choose the instance to move it to.' }),
      async (c) => {
        const { key, run: name } = c.req.valid('param');

        return c.json({
          split: await app.split.moveRun(key, name, c.req.valid('json').instance),
        });
      },
    )
    // Which other linked instances could take a run in one of the owner's projects.
    .get('/link/repository', async (c) =>
      c.json(await app.split.runInstances(c.req.query('project') ?? '')),
    );
