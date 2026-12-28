import { vmAt } from '@visor/shared/link/vm-address';
import type { ModelChoice } from '@visor/shared/models/model-options';
import { parseRequest, RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { lineIdFor, SplitLinesSchema } from '@visor/shared/workflow/orchestration';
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
  requireModelForVm: (model: ModelChoice | undefined) => Promise<void>;
  peers: Pick<Peers, 'other' | 'identity'>;
  repository?: string;
};

const invalid = (message: string) => new RequestError('invalid-request', message);

const remoteProblem = async (
  line: SplitLine,
  { peers, repository, requireModelForVm }: LineChecks,
) => {
  if (!line.instance) return undefined;

  if (!peers.other(line.instance)) {
    return `${line.instance} isn't another instance or VM you can use. Leave it out to run the part here.`;
  }

  if (vmAt(line.instance)) await requireModelForVm(line.model);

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
      throw invalid(
        `${line.project} isn't one of the owner's projects. ${checks.projects.length ? `Choose one of: ${checks.projects.join(', ')}.` : 'They have none yet.'}`,
      );
    }

    const problem = line.instance
      ? await remoteProblem(line, checks)
      : await hereProblem(line, checks);

    if (problem) throw invalid(problem);
  }
};

export const lineIds = (titles: readonly string[], used: readonly string[]) => {
  const taken = new Set(used);

  return titles.map((title) => {
    const id = lineIdFor(title, taken);

    taken.add(id);

    return id;
  });
};

export const parseLines = (lines: unknown) =>
  parseRequest(SplitLinesSchema, lines, 'Give each part a title and a brief.');
