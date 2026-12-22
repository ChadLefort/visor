import { useApp } from '@visor/cli-shared/app/context';
import { useCopy } from '@visor/cli-shared/hooks/useCopy';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { canChangeProject, canChangeRuntime } from '@visor/shared/chats/before-worktree';
import { phoneClients, resourceContainers, resourceLinks } from '@visor/shared/chats/resources';
import { requiresRepository, runtimeLabel } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { SiteSchema } from '@visor/shared/sites/sites';
import { displayTime } from '@visor/shared/time/display-time';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { OWN_VM, ticketRunsInLabel } from '@visor/shared/vms/runs-in';
import * as z from 'zod/mini';

import { conversationActions } from '../backend/actions';
import { useRead } from '../backend/useRead';
import { useChat } from '../screen/store';
import type { Overlay } from '../screen/store';
import type { PanelRow } from '../window/PanelList';
import { Aside, Entry, fact } from './fact-rows';

const SitesSchema = z.object({ sites: z.array(SiteSchema) });

type Change = (overlay: Overlay) => { end: string; run: () => void };

const runtimeRows = (ticket: Ticket, change: Change): PanelRow[] => {
  const { workspaceRuntime, vm } = ticket;

  if (!canChangeRuntime(ticket)) return [fact('Runs in', ticketRunsInLabel(ticket))];

  return [
    fact('Runs in', runtimeLabel(workspaceRuntime), change('chat-runtime')),
    ...(workspaceRuntime === 'vm'
      ? [fact('VM', vm ? repositoryName(vm) : OWN_VM.label, change('chat-vm'))]
      : []),
  ];
};

export const useWorkspaceRows = (ticket: Ticket): PanelRow[] => {
  const { chats } = useApp();
  const copy = useCopy();
  const run = useRun();
  const browse = useBrowse();
  const open = useChat((state) => state.open);
  const { workspace, branch, repository } = ticket;
  const change: Change = (overlay) => ({ end: 'Change', run: () => open(overlay) });

  const sites = useRead({
    path: API_PATHS.sites,
    schema: SitesSchema,
    wanted: Boolean(ticket.services?.length),
  })?.sites;

  const copied = (title: string, target: string): PanelRow => ({
    id: `copy-${target}`,
    start: <Entry title={title} end={<Aside>Copy</Aside>} notes={[target]} />,
    run: () => copy(target),
  });

  return [
    ...(requiresRepository(ticket)
      ? [
          fact(
            'Project',
            repository ? repositoryName(repository) : 'None',
            canChangeProject(ticket) ? change('chat-project') : undefined,
          ),
        ]
      : []),
    fact('Started', displayTime(ticket.createdAt)),
    ...(workspace ? [copied('Workspace', pathInVm(workspace))] : []),
    ...(branch ? [fact('Branch', branch)] : []),
    ...(ticket.plainFolder && !ticket.vm ? [] : runtimeRows(ticket, change)),
    ...resourceContainers(ticket).map(({ title, target }) => copied(title, target)),
    ...resourceLinks(ticket, sites ?? []).map(({ title, target }): PanelRow => ({
      id: `link-${target}`,
      start: <Entry title={title} end={<Aside>→</Aside>} notes={[target]} />,
      run: () => browse(target),
    })),
    ...phoneClients(ticket).map(({ service }) =>
      fact(service, '', {
        id: `phone-${service}`,
        end: 'Open on phone',
        run: () => run(() => conversationActions(chats, ticket.key).phone(service)),
      }),
    ),
  ];
};
