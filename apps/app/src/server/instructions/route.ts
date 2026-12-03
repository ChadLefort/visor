import { join } from 'node:path';

import { ProjectInstructionsSchema } from '@visor/shared/agents/subagent-files';
import { parseRequest } from '@visor/shared/responses';
import { Hono } from 'hono';
import * as z from 'zod';

import { parsedBody, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { requireProject } from '~/server/repositories/repositories';

import {
  checkCouncil,
  parseCouncilCheck,
  parseCouncilCreate,
  parseCouncilRemove,
  parseCouncilRename,
  parseCouncilSave,
} from './council-files';
import type { CouncilFileActions } from './council-files';
import { createInstructions, parseInstructionsChange } from './instructions';
import type { Instructions } from './instructions';
import { PROJECT_INSTRUCTION_NAMES } from './project-instructions';
import {
  checkSubagent,
  parseSubagentCheck,
  parseSubagentCreate,
  parseSubagentRemove,
  parseSubagentRename,
  parseSubagentSave,
} from './subagent-files';
import type { SubagentFileActions } from './subagent-files';

// Room for the longest instructions, escaped as JSON.
const BODY_LIMIT = 512 * 1024;

const ok = { ok: true } as const;

export const createInstructionsRoutes = (instructions: Instructions) =>
  new Hono<ApiEnv>()
    .get('/instructions', async (c) => c.json(await instructions.readAll()))
    .post('/instructions', parsedBody(parseInstructionsChange, BODY_LIMIT), async (c) => {
      const { name, text } = c.req.valid('json');

      return c.json(await instructions.save(name, text));
    });

export type InstructionsApp = ReturnType<typeof createInstructionsRoutes>;

const ProjectQuery = z.object({ project: z.string().min(1).max(4096) });

const parseProjectInstructions = (input: unknown) =>
  parseRequest(ProjectInstructionsSchema, input, "Name the project and its AGENTS.md's text.");

// A project with only a CLAUDE.md has that loaded, until an AGENTS.md saved here takes its place.
const readProjectFile = async (project: string) => {
  const file = await createInstructions(project).read('AGENTS.md');
  const [, loaded] = PROJECT_INSTRUCTION_NAMES;

  return file.state === 'missing' && (await Bun.file(join(project, loaded)).exists())
    ? { ...file, loaded }
    : file;
};

export const createProjectInstructionsRoutes = (projects: () => Promise<string[]>) => {
  const of = async (project: string) =>
    createInstructions(requireProject(await projects(), project));

  return new Hono<ApiEnv>()
    .get('/project-instructions', queryOf(ProjectQuery), async (c) =>
      c.json(await readProjectFile(requireProject(await projects(), c.req.valid('query').project))),
    )
    .post('/project-instructions', parsedBody(parseProjectInstructions, BODY_LIMIT), async (c) => {
      const { project, text } = c.req.valid('json');

      return c.json(await (await of(project)).save('AGENTS.md', text));
    });
};

export type ProjectInstructionsApp = ReturnType<typeof createProjectInstructionsRoutes>;

const ProjectScopeQuery = z.object({ project: z.string().min(1).max(4096).optional() });

export const createSubagentFileRoutes = (subagents: SubagentFileActions) =>
  new Hono<ApiEnv>()
    .get('/subagent-files', queryOf(ProjectScopeQuery), async (c) =>
      c.json(await subagents.list(c.req.valid('query').project)),
    )
    .post('/subagent-files', parsedBody(parseSubagentSave, BODY_LIMIT), async (c) =>
      c.json(await subagents.save(c.req.valid('json'))),
    )
    .post('/subagent-files/create', parsedBody(parseSubagentCreate, BODY_LIMIT), async (c) =>
      c.json(await subagents.create(c.req.valid('json'))),
    )
    .post('/subagent-files/rename', parsedBody(parseSubagentRename), async (c) =>
      c.json(await subagents.rename(c.req.valid('json'))),
    )
    .post('/subagent-files/remove', parsedBody(parseSubagentRemove), async (c) => {
      await subagents.remove(c.req.valid('json'));

      return c.json(ok);
    })
    .post('/subagent-files/check', parsedBody(parseSubagentCheck, BODY_LIMIT), (c) => {
      const { name, text } = c.req.valid('json');

      return c.json(checkSubagent(name, text));
    });

export type SubagentFilesApp = ReturnType<typeof createSubagentFileRoutes>;

export const createCouncilFileRoutes = (councils: CouncilFileActions) =>
  new Hono<ApiEnv>()
    .get('/council-files', queryOf(ProjectScopeQuery), async (c) =>
      c.json(await councils.list(c.req.valid('query').project)),
    )
    .post('/council-files', parsedBody(parseCouncilSave, BODY_LIMIT), async (c) =>
      c.json(await councils.save(c.req.valid('json'))),
    )
    .post('/council-files/create', parsedBody(parseCouncilCreate), async (c) =>
      c.json(await councils.create(c.req.valid('json'))),
    )
    .post('/council-files/rename', parsedBody(parseCouncilRename), async (c) =>
      c.json(await councils.rename(c.req.valid('json'))),
    )
    .post('/council-files/remove', parsedBody(parseCouncilRemove), async (c) => {
      await councils.remove(c.req.valid('json'));

      return c.json(ok);
    })
    .post('/council-files/check', parsedBody(parseCouncilCheck, BODY_LIMIT), (c) => {
      const { name, text } = c.req.valid('json');

      return c.json(checkCouncil(name, text));
    });

export type CouncilFilesApp = ReturnType<typeof createCouncilFileRoutes>;
