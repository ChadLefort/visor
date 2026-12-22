import { useRenderer } from '@opentui/react';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { copyText } from '@visor/cli-shared/hooks/useSelectionClipboard';
import { phoneClients, resourceContainers, resourceLinks } from '@visor/shared/chats/resources';
import { requiresRepository, runtimeLabel } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { SiteSchema } from '@visor/shared/sites/sites';
import * as z from 'zod/mini';

import { conversationActions } from '../backend/actions';
import { useRead } from '../backend/useRead';
import { useRun } from '../conversation/useRun';
import type { PanelRow } from '../details/PanelList';
import { useBrowse } from '../links/useBrowse';
import { shortTime } from '../window/short-time';
import { Aside, Entry, fact } from './fact-rows';

const SitesSchema = z.object({ sites: z.array(SiteSchema) });

export const useWorkspaceRows = (ticket: Ticket): PanelRow[] => {
  const { chats } = useApp();
  const renderer = useRenderer();
  const { toast } = useToast();
  const run = useRun();
  const browse = useBrowse();
  const { workspace, branch, repository } = ticket;

  const sites = useRead({
    name: 'sites',
    path: '/api/sites',
    schema: SitesSchema,
    wanted: Boolean(ticket.services?.length),
  })?.sites;

  const copied = (title: string, target: string): PanelRow => ({
    id: `copy-${target}`,
    start: <Entry title={title} end={<Aside>Copy</Aside>} notes={[target]} />,
    run: () => {
      copyText(renderer, target);
      toast(`Copied ${target}`);
    },
  });

  return [
    ...(requiresRepository(ticket)
      ? [fact('Project', repository ? repositoryName(repository) : 'None')]
      : []),
    fact('Started', shortTime(ticket.createdAt)),
    ...(workspace ? [copied('Workspace', workspace)] : []),
    ...(branch ? [fact('Branch', branch)] : []),
    ...(ticket.plainFolder ? [] : [fact('Runtime', runtimeLabel(ticket.workspaceRuntime))]),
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
