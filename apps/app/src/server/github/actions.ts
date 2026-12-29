import { ACTION_RUN_FIELDS, parseActionRun } from '@visor/shared/github/github';
import * as z from 'zod/mini';

const RunsSchema = z.catch(z.array(z.unknown()), []);

export type GithubRead = (args: string[]) => Promise<unknown>;

export const readActionRuns = async (read: GithubRead, repository: string, filters: string[]) =>
  RunsSchema.parse(
    await read(['run', 'list', '--repo', repository, ...filters, '--json', ACTION_RUN_FIELDS]),
  ).map(parseActionRun);

export const readActionRun = async (
  read: GithubRead,
  repository: string,
  id: number,
  includeJobs = false,
) =>
  parseActionRun(
    await read([
      'run',
      'view',
      String(id),
      '--repo',
      repository,
      '--json',
      `${ACTION_RUN_FIELDS}${includeJobs ? ',jobs' : ''}`,
    ]),
  );
