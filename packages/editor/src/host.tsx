import type { QueryClient } from '@tanstack/react-query';
import type { CodeChanges } from '@visor/shared/code/code';
import type { EditorSelection } from '@visor/shared/code/editor';
import type { AgentComment, ResolvedComment, Ticket } from '@visor/shared/types';
import { type ComponentType, createContext, type ReactNode, use } from 'react';

import type { SentComment } from './comments/snippets';
import type { EditorNavigation } from './file-editor/file-opener';
import type { SessionAgent } from './file-editor/session';

type CommentEditorProps = {
  folder: string;
  label: string;
  initialText: string;
  onChange: (note: string) => void;
  onSave: (note: string) => void;
  /** Sends it now to the conversation with this key. */
  onSend: (note: string, key: string) => void;
  /** Starts a side chat with it instead, in this folder. */
  onStartChat: (note: string) => void;
  onCancel: () => void;
};

type CommentCardProps = {
  label: string;
  text: string;
  /** Beside the label, for a comment that's past being a draft. */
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

/** One message under a comment, in the order they were said. */
export type ThreadReply = { id: string; by: 'agent' | 'owner'; text: string; at: string };

/** What's become of a comment since: whether it's been dealt with, and what's been said. */
export type CommentThread = { resolved?: ResolvedComment; replies: ThreadReply[] };

export type SentCard = { comment: SentComment; thread: CommentThread };

export type AgentCard = { comment: AgentComment; conversation: Ticket; thread: CommentThread };

type TerminalPaneProps = {
  id: string;
  folder: string;
  takeFocus: boolean;
  onOpened: () => void;
  onClosed: () => void;
  onClose: () => void;
};

export type OpenInPiProps = EditorSelection & { compact?: boolean; isDisabled?: boolean };

/**
 * What the editor needs from whatever it's embedded in: conversations to ask, how a comment is
 * written, a diff, Markdown and a way to get to the Code view. `DiffModal` may be lazy.
 */
export type EditorHost = {
  navigation: EditorNavigation;
  agent: (client: QueryClient, folder: string) => SessionAgent;
  CommentEditor: ComponentType<CommentEditorProps>;
  CommentCard: ComponentType<CommentCardProps>;
  SentCommentCard: ComponentType<
    SentCard & { folder: string; onDismiss: () => void; onDone?: () => void }
  >;
  AgentCommentCard: ComponentType<AgentCard & { folder: string; onDone?: () => void }>;
  /** Hands down the comments in a folder that have gone to a conversation or come from one. */
  FolderComments: ComponentType<{
    folder: string;
    children: (comments: { sent: SentCard[]; agent: AgentCard[] }) => ReactNode;
  }>;
  /** Hears what changes on disk in a folder, until what it returns is called. */
  watchFolderChanges: (folder: string, listener: (changes: CodeChanges) => void) => () => void;
  /** A shell in the place of a second editor. May be lazy. */
  TerminalPane: ComponentType<TerminalPaneProps>;
  DiffModal: ComponentType<DiffModalProps>;
  MarkdownPreview: ComponentType<{ text: string }>;
  OpenInPi: ComponentType<OpenInPiProps>;
  /** Reopens the folder's side chats beside the code, and shows nothing while it has none. */
  SideChats: ComponentType<{ folder: string }>;
};

export const EditorHostContext = createContext<EditorHost | undefined>(undefined);

export const useEditorHost = () => {
  const host = use(EditorHostContext);

  if (!host) throw new Error('The editor needs an EditorHostContext above it.');

  return host;
};
