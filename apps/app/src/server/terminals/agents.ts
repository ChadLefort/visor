import { randomBytes } from 'node:crypto';

import {
  AGENT_CLIS,
  type AgentIdSchema,
  type AgentPlace,
  type StartAgent,
} from '@visor/shared/terminals';
import type * as z from 'zod/mini';

import { homeDirectory } from '@/server/runtime/home';
import { which } from '@/server/setup/search-path';

import type { Terminals } from './sessions';

const MISSING = "This machine doesn't have that agent.";
const NOT_A_PROJECT = "That isn't one of your projects.";

type AgentOptions = {
  /** The owner's project folders, the only folders a place can name. */
  projects: () => Promise<string[]>;
  /** Where a terminal is working, for `here`. */
  folderOf: (terminal: string) => string | undefined;
  find?: (command: string) => string | undefined;
  home?: () => string;
};

/**
 * An agent to start in a fresh shell: the line typed into it, and where the shell starts. Without
 * a folder, `here` named no terminal with one, and the caller picks.
 */
export type AgentLaunch = { line: string; folder?: string };

/**
 * Which agent CLIs this machine has, and how a new shell starts one: in a Visor shell, or in a Rex
 * tab. Either way the agent's command is typed into the shell at once, which buffers it until it's
 * ready, and the shell stays when the agent ends.
 */
export const createAgentLauncher = ({
  projects,
  folderOf,
  find = which,
  home = homeDirectory,
}: AgentOptions) => {
  const installed = () => AGENT_CLIS.filter(({ command }) => find(command));

  const folderFor = async (place: AgentPlace, from?: string) => {
    switch (place.kind) {
      case 'home':
        return home();
      case 'project':
        return (await projects()).includes(place.path) ? place.path : undefined;
      default:
        return from ? folderOf(from) : undefined;
    }
  };

  const launch = async (
    id: z.infer<typeof AgentIdSchema>,
    place: AgentPlace,
    from?: string,
  ): Promise<{ launch: AgentLaunch } | { error: string }> => {
    const found = installed().find((each) => each.id === id);

    if (!found) return { error: MISSING };

    const folder = await folderFor(place, from);

    if (!folder && place.kind !== 'here') return { error: NOT_A_PROJECT };

    return { launch: { line: `${found.command}\r`, ...(folder ? { folder } : {}) } };
  };

  return {
    installed,
    launch,
    /** A new Visor shell that starts the agent, which the phone opens by its id as any shell. */
    start: async (terminals: Terminals, { agent, place, from }: StartAgent) => {
      const read = await launch(agent, place, from);

      if ('error' in read) return read;

      const terminal = `agent-${randomBytes(8).toString('hex')}`;
      const folder = read.launch.folder ?? home();

      terminals.open(terminal, folder, { cols: 80, rows: 24 });
      terminals.write(terminal, read.launch.line);

      return { id: terminal, folder };
    },
  };
};

export type AgentLauncher = ReturnType<typeof createAgentLauncher>;
