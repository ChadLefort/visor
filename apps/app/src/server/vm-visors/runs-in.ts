import type { NewChatInput } from '@visor/shared/chats/chats';
import type { Project } from '@visor/shared/projects/projects';
import { RequestError } from '@visor/shared/responses';
import { isInVm, pathInVm } from '@visor/shared/vms/in-vm';
import { runsInLabel, vmChoices, withVmInUse } from '@visor/shared/vms/runs-in';
import type { RunsIn, VmChoice } from '@visor/shared/vms/runs-in';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import { UNREADABLE_VM } from '@visor/shared/vms/vm-protocol';

import { ticketProjects } from '~/server/jira/ticket-projects';
import { captureGit } from '~/server/processes/git';
import { isRepository } from '~/server/repositories/repositories';
import type { listVms } from '~/server/vms/vm-cli';

export type NewChatPlace = Pick<NewChatInput, 'folder' | 'mode' | 'worktree'> & {
  ticket?: string;
};

type SavedProject = Pick<Project, 'path' | 'vm' | 'filesPicked'>;

type Options = {
  projects: () => Promise<readonly SavedProject[]>;
  vms: typeof listVms;
  readSettings: () => Promise<Parameters<typeof ticketProjects>[0]>;
  vmHolding: (directory: string) => Promise<string | undefined>;
  hasRepository?: (project: string) => Promise<boolean>;
};

// A saved project can also be a directory inside a repository.
const inRepository = async (path: string) =>
  (await captureGit(['-C', path, 'rev-parse', '--git-dir'], { stderr: 'ignore' })).ok;

const usualVm = (
  directory: string,
  project: SavedProject | undefined,
  choices: readonly VmChoice[],
) => {
  const made = (folder: string) =>
    choices.some((choice) => choice.made && choice.folder === folder);

  if (directory !== project?.path && made(directory)) return directory;

  if (!project?.vm || made(project.vm)) return project?.vm ?? null;

  return project.vm === directory ? (choices[0]?.folder ?? null) : null;
};

const asksOf = (project: SavedProject, worktree?: string): RunsIn['asks'] => {
  const asks = { where: project.vm === undefined && !worktree, files: !project.filesPicked };

  return asks.where || asks.files ? { project: project.path, ...asks } : undefined;
};

export const createRunsIn = ({
  projects,
  vms,
  vmHolding,
  readSettings,
  hasRepository = inRepository,
}: Options) => {
  const projectAt = async (path: string) => (await projects()).find((each) => each.path === path);

  const folderFor = async ({ folder, ticket }: NewChatPlace) => {
    if (!ticket) return folder;

    const paths = (await projects()).map(({ path }) => path);

    return ticketProjects(await readSettings(), ticket, paths)[0];
  };

  const read = async (place: NewChatPlace): Promise<RunsIn> => {
    const { mode, worktree } = place;
    const folder = await folderFor(place);

    if (!folder) return { vm: null, choices: [] };

    if (isInVm(folder)) {
      return { vm: (await vmHolding(pathInVm(folder))) ?? null, choices: [] };
    }

    const project = await projectAt(folder);
    const directory = worktree ?? folder;
    const saved = project?.vm && vmHolds(project.vm, directory) ? project.vm : null;

    const listed = await vms(undefined, {
      folders: [directory, ...(saved ? [saved] : [])],
    }).catch((error: unknown) => {
      if (error instanceof Error && error.message.startsWith(UNREADABLE_VM)) throw error;

      return undefined;
    });

    const copied = await (project ? hasRepository(folder) : isRepository(folder));

    const offered = vmChoices(listed, directory, mode === 'worktree' && !worktree).filter(
      ({ made }) => made || copied,
    );

    const vm = listed ? usualVm(directory, project, offered) : saved;
    const choices = withVmInUse(offered, vm);

    const asks = choices.length && copied && project ? asksOf(project, worktree) : undefined;

    return {
      ...(asks ? { asks } : {}),
      vm,
      choices: choices.length
        ? [
            { vm: null, label: runsInLabel(null) },
            ...choices.map(({ folder: vm, label, description, copies }) => ({
              vm,
              label,
              description,
              copies,
            })),
          ]
        : [],
    };
  };

  const usual = async (place: NewChatPlace) => {
    const { folder, worktree } = place;

    if (!folder) return undefined;

    const project = await projectAt(folder);

    if (project && !project.vm && !worktree) return undefined;

    const { vm } = await read(place);

    if (!vm && project?.vm && !worktree) {
      throw new RequestError(
        'unavailable',
        `${project.path} runs in the VM for ${project.vm}, which isn’t there any more. Pick where it runs in Edit project.`,
      );
    }

    return vm ?? (project?.vm ? null : undefined);
  };

  return {
    read,
    usual,
    ofProject: async (folder: string) => {
      const { vm, choices } = await read({ folder, mode: 'folder' });
      const offered = choices.flatMap((choice) => choice.vm ?? []);

      return vm ?? (offered.includes(folder) ? folder : offered[0]) ?? folder;
    },
  };
};
