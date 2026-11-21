import { randomBytes } from 'node:crypto';

import {
  AGENT_CLIS,
  type AgentCli,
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

/** A terminal that runs an agent, which the phone opens like any other once it's started. */
export const AGENT_TERMINAL = /^agent-[0-9a-f]{16}$/;

type AgentOptions = {
  /** The owner's project folders, the only folders a place can name. */
  projects: () => Promise<string[]>;
  /** Where a terminal is working, for `here`. */
  folderOf: (terminal: string) => string | undefined;
  find?: (command: string) => string | undefined;
  home?: () => string;
};

type AgentId = z.infer<typeof AgentIdSchema>;

type Found = {
  agent: (id: string) => AgentCli | undefined;
  folder: (place: AgentPlace, from?: string) => Promise<string | undefined>;
};

/**
 * A new Visor shell that starts the agent, in the place named or home: the phone opens it by its
 * id as it opens any shell.
 */
const startAgent = async (
  { agent, folder, home }: Found & { home: () => string },
  terminals: Terminals,
  { agent: id, place, from }: StartAgent,
) => {
  const found = agent(id);

  if (!found) return { error: MISSING };

  const where = (await folder(place, from)) ?? (place.kind === 'here' ? home() : undefined);

  if (!where) return { error: NOT_A_PROJECT };

  const terminal = `agent-${randomBytes(8).toString('hex')}`;

  terminals.open(terminal, where, { cols: 80, rows: 24 });
  terminals.write(terminal, `${found.command}\r`);

  return { id: terminal, folder: where };
};

/** What a Rex tab runs for an agent, and where; `here` is left to the pane. */
const agentTab = async ({ agent, folder }: Found, id: AgentId | undefined, place?: AgentPlace) => {
  const found = id ? agent(id) : undefined;

  if (!found) return { error: MISSING };

  if (!place || place.kind === 'here') return { launch: { command: found.command } };

  const where = await folder(place);

  return where ? { launch: { command: found.command, folder: where } } : { error: NOT_A_PROJECT };
};

/** Which agent CLIs this machine has, and the folders a new one may start in. */
export const createAgentLauncher = ({
  projects,
  folderOf,
  find = which,
  home = homeDirectory,
}: AgentOptions) => {
  const installed = () => AGENT_CLIS.filter(({ command }) => find(command));
  const agent = (id: string): AgentCli | undefined => installed().find((each) => each.id === id);

  const folder = async (place: AgentPlace, from?: string) => {
    switch (place.kind) {
      case 'home':
        return home();
      case 'project':
        return (await projects()).includes(place.path) ? place.path : undefined;
      default:
        return from ? folderOf(from) : undefined;
    }
  };

  return {
    installed,
    agent,
    /**
     * The folder a place names, or nothing when it names no folder the owner works in. `here` is
     * the folder `from` works in, or left to the caller when it has none.
     */
    folder,
    start: (terminals: Terminals, request: StartAgent) =>
      startAgent({ agent, folder, home }, terminals, request),
    launch: (id: AgentId | undefined, place?: AgentPlace) => agentTab({ agent, folder }, id, place),
  };
};

export type AgentLauncher = ReturnType<typeof createAgentLauncher>;
