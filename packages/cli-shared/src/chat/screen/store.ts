import type { GIT_SIDES } from '@visor/shared/git/git';
import { createContext, use } from 'react';
import { createStore, useStore } from 'zustand';

import { createDrafts } from './drafts';
import type { DraftState } from './drafts';

export type ChatPane = 'composer' | 'transcript' | 'dock' | 'sidebar' | 'details';

export const DETAIL_TABS = ['details', 'changes', 'history'] as const;

export type DetailTab = (typeof DETAIL_TABS)[number];

export type ChatPage = 'snooze' | 'move-chat' | 'remove-chat' | 'chat-links';

export type Overlay =
  | ChatPage
  | 'chat-actions'
  | 'palette'
  | 'needs-you'
  | 'archived'
  | 'model'
  | 'thinking'
  | 'theme'
  | 'where'
  | 'link'
  | 'work'
  | 'usage'
  | 'read'
  | 'links'
  | 'checks'
  | 'part'
  | 'seat'
  | 'carry-on'
  | 'move-run'
  | 'combine'
  | 'git'
  | 'git-menu'
  | 'compare'
  | 'commit-menu'
  | 'commit-model'
  | 'find-commit';

export type Editing = {
  what: 'part' | 'request' | 'focus' | 'title' | 'commit' | 'todo' | 'due';
  id?: string;
};

export type OpenDiff = {
  scope: string;
  path?: string;
  commit?: string;
  side?: (typeof GIT_SIDES)[number];
};

type ChatStart = { key?: string };

type ChatValues = {
  key?: string;
  agent?: string;
  diff?: OpenDiff;
  pane: ChatPane;
  mode: 'insert' | 'normal';
  vim: boolean;
  tab: DetailTab;
  overlay?: Overlay;
  target?: string;
  editing?: Editing;
  leader: boolean;
  sidebar?: boolean;
  details?: boolean;
  focused: boolean;
  folds: Record<string, boolean>;
  selected: Partial<Record<ChatPane, string>>;
  latest: number;
};

type ChatMoves = {
  openChat: (key: string, row?: string) => void;
  newChat: () => void;
  openAgent: (id: string) => void;
  closeAgent: () => void;
  openDock: () => void;
  edit: (editing?: Editing, text?: string) => void;
  openDiff: (diff?: OpenDiff) => void;
  focus: (pane: ChatPane) => void;
  write: () => void;
  setMode: (mode: ChatValues['mode']) => void;
  setVim: (vim: boolean) => void;
  showTab: (tab: DetailTab) => void;
  showDetails: (shown: boolean, pane?: ChatPane) => void;
  showSidebar: (shown: boolean) => void;
  toggleFocused: () => void;
  open: (overlay?: Overlay, target?: string) => void;
  setLeader: (leader: boolean) => void;
  fold: (rows: Record<string, boolean>) => void;
  select: (pane: ChatPane, id: string | undefined) => void;
  toLatest: () => void;
};

export type ChatState = ChatValues & ChatMoves & DraftState;

const CHAT_OPENED = {
  agent: undefined,
  diff: undefined,
  pane: 'composer',
  mode: 'insert',
  tab: 'details',
  overlay: undefined,
  target: undefined,
  editing: undefined,
  leader: false,
  folds: {},
  selected: {},
} satisfies Partial<ChatValues>;

type SetChat = (change: (state: ChatState) => Partial<ChatState>) => void;

const createVim = (set: SetChat): Pick<ChatState, 'vim' | 'setMode' | 'setVim'> => ({
  vim: false,
  setMode: (mode) => set(({ vim }) => ({ mode: vim ? mode : 'insert' })),
  setVim: (vim) => set(({ mode }) => ({ vim, mode: vim ? mode : 'insert' })),
});

const afterEditing = (before?: Editing): Partial<ChatValues> => {
  switch (before?.what) {
    case 'commit':
      return { pane: 'details', overlay: undefined };
    case 'title':
      return { pane: 'composer', overlay: undefined };
    case 'todo':
    case 'due':
      return { pane: 'composer', overlay: 'work', target: before.id };
    default:
      return { pane: 'dock', overlay: undefined };
  }
};

const edited = (
  { key, drafts, editing: before }: ChatState,
  editing: Editing | undefined,
  text: string,
): Partial<ChatState> => {
  const at = draftKeyOf({ key, editing: editing ?? before });
  const commits = before?.what === 'commit';

  return {
    editing,
    ...(editing ? { pane: 'composer', overlay: undefined } : afterEditing(before)),
    mode: 'insert',
    drafts: { ...drafts, [at]: editing || commits ? drafts[at] || text : '' },
  };
};

export const createChatStore = ({ key }: ChatStart) =>
  createStore<ChatState>()((set) => ({
    ...CHAT_OPENED,
    key,
    ...createDrafts(set),
    ...createVim(set),
    focused: false,
    latest: 0,
    toLatest: () => set(({ latest }) => ({ latest: latest + 1 })),
    openChat: (key, row) =>
      set({ ...CHAT_OPENED, key, ...(row ? { pane: 'dock', selected: { dock: row } } : {}) }),
    newChat: () => set({ ...CHAT_OPENED, key: undefined }),
    openAgent: (agent) =>
      set(({ selected }) => ({
        agent,
        diff: undefined,
        pane: 'transcript',
        overlay: undefined,
        selected: { ...selected, transcript: undefined },
      })),
    closeAgent: () =>
      set(({ selected }) => ({
        agent: undefined,
        pane: 'transcript',
        selected: { ...selected, transcript: undefined },
      })),
    openDock: () => set({ pane: 'dock', agent: undefined, diff: undefined }),
    edit: (editing, text = '') => set((state) => edited(state, editing, text)),
    openDiff: (diff) => set({ diff, agent: undefined, pane: diff ? 'transcript' : 'details' }),
    focus: (pane) => set(pane === 'composer' ? { pane, diff: undefined } : { pane }),
    write: () => set({ pane: 'composer', mode: 'insert', diff: undefined }),
    showTab: (tab) =>
      set(({ tab: before, selected }) => ({
        tab,
        details: true,
        focused: false,
        pane: 'details',
        selected: tab === before ? selected : { ...selected, details: undefined },
      })),
    showDetails: (details, pane) =>
      set((state) => ({
        details,
        focused: false,
        pane: pane ?? (!details && state.pane === 'details' ? 'composer' : state.pane),
      })),
    showSidebar: (sidebar) =>
      set({ sidebar, focused: false, pane: sidebar ? 'sidebar' : 'composer' }),
    toggleFocused: () =>
      set(({ focused, pane }) => ({
        focused: !focused,
        pane: pane === 'sidebar' || pane === 'details' ? 'composer' : pane,
      })),
    open: (overlay, target) => set({ overlay, target }),
    setLeader: (leader) => set({ leader }),
    fold: (rows) => set(({ folds }) => ({ folds: { ...folds, ...rows } })),
    select: (pane, id) => set(({ selected }) => ({ selected: { ...selected, [pane]: id } })),
  }));

export type ChatStore = ReturnType<typeof createChatStore>;

const ChatStoreContext = createContext<ChatStore | null>(null);

export const ChatStoreProvider = ChatStoreContext.Provider;

export const useChatStore = () => {
  const store = use(ChatStoreContext);

  if (!store) throw new Error('useChatStore() needs a ChatStoreProvider.');

  return store;
};

export const useChat = <T>(select: (state: ChatState) => T) => useStore(useChatStore(), select);

export const NEW_CHAT_DRAFT = 'new';

export const draftKeyOf = ({
  key,
  agent,
  editing,
}: Pick<ChatState, 'key' | 'agent' | 'editing'>) => {
  if (editing) return `${key ?? NEW_CHAT_DRAFT}/edit/${editing.what}/${editing.id ?? ''}`;

  if (key === undefined) return NEW_CHAT_DRAFT;

  return agent ? `${key}/${agent}` : key;
};
