import type { QueryClient } from '@tanstack/react-query';
import type { CodeChanges } from '@visor/shared/code/code';
import type { CodeComment } from '@visor/shared/code/comments';
import type { EditorSelection } from '@visor/shared/code/editor';
import type { AgentCard, DirectoryComments, SentCard } from '@visor/shared/comment-threads/threads';
import type { KeyAction } from '@visor/shared/navigation/keybindings';
import { createContext, use } from 'react';
import type { ComponentType, ReactNode } from 'react';

import type { EditorNavigation } from './file-editor/file-opener';
import type { HeldEdits } from './file-editor/hand-over';
import type { CommentDraft, SessionAgent } from './file-editor/session';

type CommentEditorProps = {
  directory: string;
  label: string;
  initialText: string;
  isSending: boolean;
  sendTo?: string;
  onSendTo: (key: string) => void;
  onChange: (note: string) => void;
  onSave: (note: string) => void;
  onSend: (note: string, key: string) => void | Promise<void>;
  onStartChat: (note: string) => void | Promise<void>;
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

export type CommentSheets = {
  compose: (draft: CommentDraft) => void;
  open: (ids: readonly string[]) => void;
};

export type NativeComments = {
  attach: (directory: string, snippet: CodeComment) => void;
  sheets?: CommentSheets;
  show: (directory: string, path: string, cards: DirectoryComments) => void;
};

export type NativeTab = { path: string; name: string; folder?: string | undefined };

export type TabActions = {
  open: (path: string, line?: number) => void;
  close: (path: string) => void;
  closeOthers: (path: string) => void;
  read: (path: string) => Promise<HeldEdits | undefined>;
  take: (path: string, edits: HeldEdits) => Promise<boolean>;
  leave: (path: string, text: string) => Promise<void>;
};

export type NativeTabs = {
  show: (directory: string, tabs: NativeTab[], active: string | undefined) => void;
  handle: (actions: TabActions) => () => void;
};

export type NativeFiles = {
  unavailable: (directory: string, path: string, reason: string) => void;
  reveal: (directory: string, path: string) => void;
};

export type EditorSurface = {
  comments: NativeComments;
  tabs: NativeTabs;
  files: NativeFiles;
  history: (directory: string, steps: { back: boolean; forward: boolean }) => void;
  movePane: (action: KeyAction) => void;
};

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
    children: (comments: DirectoryComments) => ReactNode;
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
