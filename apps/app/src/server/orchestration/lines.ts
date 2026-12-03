import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import type { ModelChoice } from '@visor/shared/types';
import { SplitLinesSchema } from '@visor/shared/workflow/orchestration';
import type { SplitLine } from '@visor/shared/workflow/orchestration';
import {
  enabledStages,
  workflowChoices,
  workflowLookup,
} from '@visor/shared/workflow/workflow-config';

import type { Peers } from './remote-runs';

export type LineChecks = {
  settings: Pick<SettingsValues, 'workflow' | 'workflows' | 'orchestrator'>;
  projects: readonly string[];
  checkModel: (model: ModelChoice) => Promise<unknown>;
  peers: Pick<Peers, 'other' | 'identity'>;
  repository?: string;
};

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

// A line for another instance names one, and a repository that instance can find by its origin
// remote. Its workflow and model are that instance's to know.
const remoteProblem = async (line: SplitLine, { peers, repository }: LineChecks) => {
  if (!line.instance) return undefined;

  if (!peers.other(line.instance)) {
    return `${line.instance} isn't another linked instance. Leave it out to run the part here.`;
  }

  const project = line.project ?? repository;

  return project && !(await peers.identity(project))
    ? `${project} has no origin remote, so another instance can't find its own checkout of it.`
    : undefined;
};

const hereProblem = async (line: SplitLine, checks: LineChecks) => {
  const { settings, checkModel, repository } = checks;
  const choices = workflowChoices(settings);

  if (line.workflow && !choices.some((choice) => choice.id === line.workflow)) {
    return `There is no workflow called ${line.workflow}. Choose one of: ${choices.map((choice) => choice.id).join(', ')}.`;
  }

  // With no project there's nothing to change, so its workflow has to change no files.
  const workflow =
    line.workflow &&
    !line.chat &&
    !(line.project ?? repository) &&
    workflowLookup(settings)(line.workflow);

  if (workflow && enabledStages(workflow).some((stage) => !stage.readOnly)) {
    return `"${line.title}" has no project, so it can only follow a workflow that changes no files.`;
  }

  if (line.model) await checkModel(line.model);

  return undefined;
};

/**
 * Refuses a line that names a project the owner doesn't have, a workflow there isn't, a model
 * this instance can't run, an instance that isn't linked, or a repository another instance can't
 * find, and one that takes an id a run of this split already has.
 */
export const checkLines = async (
  lines: readonly SplitLine[],
  checks: LineChecks,
  used: readonly string[],
) => {
  for (const line of lines) {
    if (used.includes(line.id)) {
      throw invalid(
        `A run of this split already came from the part "${line.id}"; give it another id.`,
      );
    }

    if (line.project && !checks.projects.includes(line.project)) {
      throw invalid(`${line.project} isn't one of the owner's projects.`);
    }

    const problem = line.instance
      ? await remoteProblem(line, checks)
      : await hereProblem(line, checks);

    if (problem) throw invalid(problem);
  }
};

const slug = (title: string) =>
  title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 34)
    .replace(/-+$/, '') || 'part';

export const lineIds = (titles: readonly string[], used: readonly string[]) => {
  const taken = new Set(used);

  return titles.map((title) => {
    const base = slug(title);
    let id = base;

    for (let count = 2; taken.has(id); count++) id = `${base}-${count}`;

    taken.add(id);

    return id;
  });
};

export const parseLines = (lines: unknown) =>
  parseRequest(SplitLinesSchema, lines, 'Give each part a title and a brief.');
