import type { QueryClient } from '@tanstack/react-query';
import type { AgentComment, ResolvedComment, Ticket } from '@visor/shared/chats/ticket';
import type { CodeChanges } from '@visor/shared/code/code';
import type { EditorSelection } from '@visor/shared/code/editor';
import { createContext, use } from 'react';
import type { ComponentType, ReactNode } from 'react';

import type { SentComment } from './comments/snippets';
import type { EditorNavigation } from './file-editor/file-opener';
import type { CommentDraft, SessionAgent } from './file-editor/session';

type CommentEditorProps = {
  directory: string;
  label: string;
  initialText: string;
  onChange: (note: string) => void;
  onSave: (note: string) => void;
  onSend: (note: string, key: string) => void;
  onStartChat: (note: string) => void;
  onCancel: () => void;
};

type CommentCardProps = {
  label: string;
  text: string;
  status?: string;
  onEdit?: () => void;
  onDelete: () => void;
  deleteLabel?: string;
};

type DiffModalProps = {
  isOpen: boolean;
  ticketKey: string;
  file?: string;
  onOpenChange: (isOpen: boolean) => void;
};

export type ThreadReply = { id: string; by: 'agent' | 'owner'; text: string; at: string };

export type CommentThread = { resolved?: ResolvedComment; replies: ThreadReply[] };

export type SentCard = { comment: SentComment; thread: CommentThread };

export type AgentCard = { comment: AgentComment; conversation: Ticket; thread: CommentThread };

export type NativeComments = {
  compose: (draft: CommentDraft) => void;
  open: (ids: readonly string[]) => void;
  show: (directory: string, path: string, cards: { sent: SentCard[]; agent: AgentCard[] }) => void;
};

export type NativeTab = { path: string; name: string; folder?: string | undefined };

export type TabActions = {
  open: (path: string) => void;
  close: (path: string) => void;
  closeOthers: (path: string) => void;
};

export type NativeTabs = {
  show: (directory: string, tabs: NativeTab[], active: string | undefined) => void;
  handle: (actions: TabActions) => () => void;
};

export type EditorSurface = { comments: NativeComments; tabs: NativeTabs };

type GitPanelProps = {
  directory: string;
  tab: 'changes' | 'history';
  onTab: (tab: 'changes' | 'history') => void;
  onOpen: (path: string) => void;
  showing?: string;
};

type GitViewProps = { directory: string; path: string; onOpen: (path: string) => void };

type GitFilesProps = GitViewProps & {
  onBack: () => void;
};

/** Git views use paths starting with `/`. */
export type EditorGit = {
  Panel: ComponentType<GitPanelProps>;
  View: ComponentType<GitViewProps>;
  Files: ComponentType<GitFilesProps>;
  hasFiles: (path: string) => boolean;
  label: (path: string) => { name: string; title: string };
};

type TerminalPaneProps = {
  id: string;
  directory: string;
  takeFocus: boolean;
  onOpened: () => void;
  onClosed: () => void;
  onClose: () => void;
};

export type OpenInPiProps = EditorSelection & { compact?: boolean; isDisabled?: boolean };

export type EditorHost = {
  navigation: EditorNavigation;
  agent: (client: QueryClient, directory: string) => SessionAgent;
  CommentEditor: ComponentType<CommentEditorProps>;
  CommentCard: ComponentType<CommentCardProps>;
  SentCommentCard: ComponentType<
    SentCard & { folder: string; onDismiss: () => void; onDone?: () => void }
  >;
  AgentCommentCard: ComponentType<AgentCard & { folder: string; onDone?: () => void }>;
  DirectoryComments: ComponentType<{
    folder: string;
    children: (comments: { sent: SentCard[]; agent: AgentCard[] }) => ReactNode;
  }>;
  watchDirectoryChanges: (
    directory: string,
    listener: (changes: CodeChanges) => void,
  ) => () => void;
  TerminalPane: ComponentType<TerminalPaneProps>;
  DiffModal: ComponentType<DiffModalProps>;
  MarkdownPreview: ComponentType<{ text: string }>;
  OpenInPi: ComponentType<OpenInPiProps>;
  SideChats: ComponentType<{ folder: string }>;
  git?: EditorGit;
  surface?: EditorSurface;
};

export const EditorHostContext = createContext<EditorHost | undefined>(undefined);

export const useEditorHost = () => {
  const host = use(EditorHostContext);

  if (!host) throw new Error('The editor needs an EditorHostContext above it.');

  return host;
};
