import { gitJumpCommands } from '@visor/editor/git/jump';
import { useEditorLaunch } from '@visor/editor/open-in/useEditorLaunch';
import { OPEN_GIT } from '@visor/editor/tab-commands';
import { isArchived } from '@visor/shared/chats/archive';
import { canForkToPi } from '@visor/shared/chats/pi-handoff';
import { hasRepository, isChat, worksInVm } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { definition } from '@visor/shared/navigation/keybindings';
import { useCommands } from '@visor/ui/commands/registry';
import type { Command } from '@visor/ui/commands/registry';
import { GitBranch, GitFork, Pencil } from 'lucide-react';
import { use, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { archiveMenuItem, useArchiveConversations } from '~/web/archive/archive';
import { useOpenCode } from '~/web/code/hooks';
import { RunPanelContext } from '~/web/runs/run-panel';
import type { RunPanelControl } from '~/web/runs/run-panel';
import { mutateWithRetry } from '~/web/shared/mutate-with-retry';

const shownTitle = (key: string) =>
  Array.from(document.querySelectorAll(`[data-run-title="${CSS.escape(key)}"]`)).find(
    (title) => title.getClientRects().length > 0,
  ) ?? null;

const gitCommands = (panel: RunPanelControl): Command[] => [
  {
    id: 'git',
    label: 'Git',
    icon: GitBranch,
    keys: 'app.diff',
    run: () => panel.toggle('changes'),
  },
  {
    id: `${OPEN_GIT}-chat`,
    label: definition('leader.diff').label,
    icon: GitBranch,
    leader: 'leader.diff',
    replaces: OPEN_GIT,
    run: () => panel.toggle('changes'),
  },
  ...gitJumpCommands(panel.show),
];

export const useToolbarState = (ticket: Ticket, dashboard?: Dashboard) => {
  const [forkOpen, setForkOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const titleRef = useRef<Element | null>(null);
  const chat = isChat(ticket);
  // A chat in a repository has a checkout to diff even before it has a worktree.
  const coding = hasRepository(ticket);
  const canFork = canForkToPi(ticket);
  const openCode = useOpenCode();
  const editor = useEditorLaunch();
  const task = dashboard?.localTasks?.find((candidate) => candidate.id === ticket.key);
  const archive = useArchiveConversations();
  const panel = use(RunPanelContext);
  // The dashboard's row, or for an archived conversation it doesn't list, the snapshot's ticket.
  const row = conversationsOf(dashboard).find((item) => item.key === ticket.key) ?? ticket;
  const archived = isArchived(row);

  const archiveItem = archiveMenuItem(
    row,
    (requests) =>
      mutateWithRetry(
        archive.mutate,
        requests,
        `Couldn't ${archived ? 'unarchive' : 'archive'} ${ticket.summary}`,
      ),
    archive.isPending,
  );

  const openRename = () => {
    titleRef.current = shownTitle(ticket.key);
    setRenameOpen(titleRef.current !== null);
  };

  useCommands([
    ...(coding ? gitCommands(panel) : []),
    ...(canFork
      ? [{ id: 'fork', label: 'Fork to Pi', icon: GitFork, run: () => setForkOpen(true) }]
      : []),
    ...(chat ? [{ id: 'rename-chat', label: 'Rename chat', icon: Pencil, run: openRename }] : []),
    {
      id: 'archive',
      label: `${archiveItem.label} conversation`,
      icon: archiveItem.icon,
      leader: 'leader.archive',
      run: archiveItem.onAction,
    },
  ]);

  return {
    forkOpen,
    setForkOpen,
    deleteOpen,
    setDeleteOpen,
    removeOpen,
    setRemoveOpen,
    renameOpen,
    setRenameOpen,
    openRename,
    titleRef,
    chat,
    coding,
    canFork,
    openCode,
    editor,
    offersEditor: editor.native && !worksInVm(ticket),
    forkLabel: chat ? 'this chat' : ticket.key,
    folder: coding ? (ticket.workspace ?? ticket.repository) : undefined,
    localTask: ticket.source === 'local' ? task : undefined,
    archive: archiveItem,
  };
};

export type ToolbarState = ReturnType<typeof useToolbarState>;

export type ToolbarVisibility = {
  workflow: boolean;
  code: boolean;
  focus: boolean;
  details: boolean;
  terminal: boolean;
};

const readVisibility = (toolbar: HTMLElement): ToolbarVisibility => {
  const shown = (selector: string) =>
    Array.from(toolbar.querySelectorAll(selector)).some(
      (element) => element.getClientRects().length > 0,
    );

  return {
    workflow: shown('[data-toolbar-action="workflow"]'),
    code: shown('[data-toolbar-action="code"]'),
    focus: shown('[data-toolbar-action="focus"]'),
    details: shown('[data-toolbar-action="details"], [data-toolbar-layout] [data-sheet-trigger]'),
    terminal: shown('[data-toolbar-action="terminal"]'),
  };
};

export const useToolbarVisibility = (ref: RefObject<HTMLDivElement | null>) => {
  const [visible, setVisible] = useState<ToolbarVisibility>({
    workflow: false,
    code: false,
    focus: false,
    details: false,
    terminal: false,
  });

  useEffect(() => {
    const toolbar = ref.current;

    if (!toolbar) return;

    const update = () => {
      const next = readVisibility(toolbar);

      setVisible((current) => {
        if (
          current.workflow === next.workflow &&
          current.code === next.code &&
          current.focus === next.focus &&
          current.details === next.details &&
          current.terminal === next.terminal
        ) {
          return current;
        }

        return next;
      });
    };

    const observer = new ResizeObserver(update);

    observer.observe(toolbar);

    const conversation = toolbar.closest('[data-conversation-panel]');

    if (conversation) observer.observe(conversation);

    return () => observer.disconnect();
  }, [ref]);

  return visible;
};
