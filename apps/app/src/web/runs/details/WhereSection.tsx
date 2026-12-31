import { canChangeProject } from '@visor/shared/chats/before-worktree';
import { isChat, requiresRepository, runsOffHost } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { ticketRunsInLabel } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { CopyButton } from '@visor/ui/controls/controls';
import { copyText } from '@visor/ui/controls/useCopy';
import { FolderGit2, GitBranch, Laptop, Server } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import type { LinkedItem } from '~/web/linked/linked-items';
import { LinkedRows } from '~/web/linked/LinkedRows';
import { BlockedHosts } from '~/web/vms/BlockedHosts';
import { CodeFilesNote } from '~/web/vms/CodeFilesNote';

import { DetailsSection } from './DetailsSection';
import { TicketRepository } from './TicketRepository';

const ICON = { size: 16, 'aria-hidden': true } as const;

const runsIn = (ticket: Ticket) => (
  <span className="details-runs-in" title={`${VM_WORDS.runsIn}: ${ticketRunsInLabel(ticket)}`}>
    {ticketRunsInLabel(ticket)}
  </span>
);

const editsIn = (ticket: Ticket) =>
  ticket.workspaceMode === 'worktree' ? 'In its own worktree' : 'In the directory';

const projectItem = (ticket: Ticket): LinkedItem => {
  const path = ticket.workspace && pathInVm(ticket.workspace);

  return {
    id: 'project',
    name: 'project',
    icon: <FolderGit2 {...ICON} />,
    title: ticket.repository ? repositoryName(ticket.repository) : 'No project',
    detail: isChat(ticket) && ticket.repository ? editsIn(ticket) : undefined,
    hint: path ?? ticket.repository,
    status: ticket.plainFolder ? undefined : runsIn(ticket),
    menu: path
      ? [
          {
            id: 'copy-path',
            label: 'Copy path',
            icon: FolderGit2,
            onAction: () => void copyText(path),
          },
        ]
      : [],
  };
};

const machineItem = (ticket: Ticket): LinkedItem => ({
  id: 'machine',
  name: 'machine',
  icon: runsOffHost(ticket.workspaceRuntime) ? <Server {...ICON} /> : <Laptop {...ICON} />,
  title: ticketRunsInLabel(ticket),
});

const branchItem = (branch: string): LinkedItem => ({
  id: 'branch',
  name: 'branch',
  icon: <GitBranch {...ICON} />,
  title: branch,
  hint: branch,
  status: <CopyButton label="Copy branch" value={branch} />,
});

type WhereSectionProps = { ticket: Ticket; children: ReactNode };

export const WhereSection: FC<WhereSectionProps> = ({ ticket, children }) => {
  const picks = requiresRepository(ticket) && canChangeProject(ticket);

  return (
    <DetailsSection id="where" title="Where">
      {picks && <TicketRepository ticket={ticket} />}
      <LinkedRows
        label="Where"
        items={[
          picks ? machineItem(ticket) : projectItem(ticket),
          ...(ticket.branch ? [branchItem(ticket.branch)] : []),
        ]}
      />
      {ticket.vm && !ticket.plainFolder && (
        <>
          <CodeFilesNote ticket={ticket} />
          <BlockedHosts folder={ticket.vm} updatedAt={ticket.updatedAt} />
        </>
      )}
      {children}
    </DetailsSection>
  );
};
