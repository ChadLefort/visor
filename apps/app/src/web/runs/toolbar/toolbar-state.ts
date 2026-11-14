import { useEditorLaunch } from '@visor/editor/open-in/useEditorLaunch';
import { isArchived } from '@visor/shared/archive';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { hasRepository, isChat, type Ticket } from '@visor/shared/types';
import { type Command, useCommands } from '@visor/ui/commands/registry';
import { Archive, ArchiveRestore, FileDiff, GitFork, Pencil } from 'lucide-react';
import { type RefObject, useEffect, useRef, useState } from 'react';

import { archiveLabel, useArchiveConversations } from '@/web/archive/archive';
import { useOpenCode } from '@/web/code/hooks';
import { mutateWithRetry } from '@/web/shared/mutate-with-retry';

// The header's title on a wide screen, or the conversation's own heading in focus mode and on phones.
const shownTitle = (key: string) =>
  Array.from(document.querySelectorAll(`[data-run-title="${CSS.escape(key)}"]`)).find(
    (title) => title.getClientRects().length > 0,
  ) ?? null;

export const useToolbarState = (ticket: Ticket, dashboard?: Dashboard) => {
  const [diffOpen, setDiffOpen] = useState(false);
  const [forkOpen, setForkOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const titleRef = useRef<Element | null>(null);
  const chat = isChat(ticket);
  // A chat in a repository has a checkout to diff even before it has a worktree.
  const coding = hasRepository(ticket);
  const openCode = useOpenCode();
  const editor = useEditorLaunch();
  const task = dashboard?.localTasks?.find((candidate) => candidate.id === ticket.key);
  const archive = useArchiveConversations();
  // The dashboard's row, or for an archived conversation it doesn't list, the snapshot's ticket.
  const row = conversationsOf(dashboard).find((item) => item.key === ticket.key) ?? ticket;
  const archived = isArchived(row);

  const toggleArchive = () =>
    mutateWithRetry(
      archive.mutate,
      [{ key: ticket.key, archived: !archived }],
      `Couldn't ${archived ? 'unarchive' : 'archive'} ${ticket.summary}`,
    );

  const openRename = () => {
    titleRef.current = shownTitle(ticket.key);
    setRenameOpen(titleRef.current !== null);
  };

  const commands: Command[] = coding
    ? [
        {
          id: 'diff',
          label: 'View diff',
          icon: FileDiff,
          keys: 'app.diff',
          run: () => setDiffOpen(!diffOpen),
        },
        { id: 'fork', label: 'Fork to Pi', icon: GitFork, run: () => setForkOpen(true) },
      ]
    : [];

  useCommands([
    ...commands,
    ...(chat ? [{ id: 'rename-chat', label: 'Rename chat', icon: Pencil, run: openRename }] : []),
    {
      id: 'archive',
      label: `${archiveLabel(row)} conversation`,
      icon: archived ? ArchiveRestore : Archive,
      leader: 'leader.archive',
      run: toggleArchive,
    },
  ]);

  return {
    diffOpen,
    setDiffOpen,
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
    openCode,
    editor,
    forkLabel: chat ? 'this chat' : ticket.key,
    folder: coding ? (ticket.workspace ?? ticket.repository) : undefined,
    localTask: ticket.source === 'local' ? task : undefined,
    archive: { archived, toggle: toggleArchive, pending: archive.isPending },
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
        )
          return current;

        return next;
      });
    };

    const observer = new ResizeObserver(update);

    observer.observe(toolbar);

    const conversation = toolbar.closest('[data-conversation-panel]');

    if (conversation) observer.observe(conversation);

    update();

    return () => observer.disconnect();
  }, [ref]);

  return visible;
};
