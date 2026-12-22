import type { View } from '@visor/cli-shared/app/view';
import type { CodeComment } from '@visor/shared/code/comments';
import type { SentTo } from '@visor/shared/comment-threads/sent-comments';
import type { GIT_SIDES } from '@visor/shared/git/git';
import { createContext, use } from 'react';
import { createStore, useStore } from 'zustand';

import { createAsides } from '../drafts/asides';
import type { AsideState } from '../drafts/asides';
import { createAttached } from '../drafts/attached';
import type { AttachedState } from '../drafts/attached';
import { createDrafts } from '../drafts/drafts';
import type { DraftState } from '../drafts/drafts';
import { createSent } from '../drafts/sent';
import type { SentState } from '../drafts/sent';
import { createSetup } from '../drafts/setup';
import type { SetupState } from '../drafts/setup';
import { createAlerts } from './alert-state';
import type { AlertState } from './alert-state';
import { landing, readsMember } from './landing';
import type { Drawn } from './landing';
import type { Size } from './layout';
import { createLineCursor } from './line-cursor';
import type { LineCursorState } from './line-cursor';
import { createList } from './list-state';
import type { ListState } from './list-state';
import { createViewed } from './viewed-state';
import type { ViewedState } from './viewed-state';

export type ChatPane = 'composer' | 'transcript' | 'dock' | 'sidebar' | 'details';

export const DETAIL_TABS = ['details', 'changes', 'history'] as const;

export type DetailTab = (typeof DETAIL_TABS)[number];

const CHAT_PAGES = ['snooze', 'move-chat', 'remove-chat', 'chat-links', 'copy'] as const;

export type ChatPage = (typeof CHAT_PAGES)[number];

const WINDOW_OVERLAYS = [
  'bulk-actions',
  'bulk-snooze',
  'bulk-remove',
  'need-actions',
  'palette',
  'search',
  'needs-you',
  'archived',
  'theme',
  'work',
  'page',
] as const;

export type Overlay =
  | ChatPage
  | (typeof WINDOW_OVERLAYS)[number]
  | 'chat-actions'
  | 'model'
  | 'thinking'
  | 'where'
  | 'link'
  | 'context'
  | 'usage'
  | 'read'
  | 'links'
  | 'turns'
  | 'chat-project'
  | 'chat-runtime'
  | 'chat-vm'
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
  | 'find-commit'
  | 'output'
  | 'fork'
  | 'gone';

type EditorBack = { pane: ChatPane; overlay?: Overlay; target?: string };

export type CommentEditing = { what: 'comment'; id: string; on: CodeComment; to: SentTo };

export type Editing = { back: EditorBack } & (
  | {
      what: 'part' | 'request' | 'focus' | 'title' | 'commit' | 'todo' | 'due' | 'review';
      id?: string;
    }
  | CommentEditing
);

export type OpenDiff = {
  scope: string;
  path?: string;
  commit?: string;
  side?: (typeof GIT_SIDES)[number];
  card?: string;
};

type ChatStart = { key?: string } & Partial<Pick<ChatState, 'alerts' | 'foldedGroups' | 'sidebar'>>;

type OpenPage = { view: View; under: { overlay?: Overlay; target?: string } };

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
  page?: OpenPage;
  editing?: Editing;
  leader: boolean;
  sidebar?: boolean;
  details?: boolean;
  focused: boolean;
  folds: Record<string, boolean>;
  selected: Partial<Record<ChatPane, string>>;
  latest: number;
  size: Size;
  drawn: Drawn;
};

type ChatMoves = {
  openChat: (key: string, row?: string) => void;
  newChat: () => void;
  chatsGone: (keys: readonly string[]) => void;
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
  openPage: (view: View) => void;
  closePage: () => void;
  setLeader: (leader: boolean) => void;
  fold: (rows: Record<string, boolean>) => void;
  select: (pane: ChatPane, id: string | undefined) => void;
  toLatest: () => void;
  resize: (size: Size) => void;
  draws: (drawn: Drawn) => void;
};

export type ChatState = ChatValues &
  ChatMoves &
  DraftState &
  AttachedState &
  SentState &
  ViewedState &
  AsideState &
  SetupState &
  ListState &
  AlertState &
  LineCursorState;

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
  picked: [],
} satisfies Partial<ChatState>;

type SetChat = (change: (state: ChatState) => Partial<ChatState>) => void;

const createVim = (set: SetChat): Pick<ChatState, 'vim' | 'setMode' | 'setVim'> => ({
  vim: false,
  setMode: (mode) => set(({ vim }) => ({ mode: vim ? mode : 'insert' })),
  setVim: (vim) => set(({ mode }) => ({ vim, mode: vim ? mode : 'insert' })),
});

const writes = ({ pane, overlay, leader }: ChatValues) =>
  pane === 'composer' && !overlay && !leader;

const edited = (
  state: ChatState,
  editing: Editing | undefined,
  text: string,
): Partial<ChatState> => {
  const { key, drafts, editing: before } = state;
  const at = draftKeyOf({ key, editing: editing ?? before });
  const commits = before?.what === 'commit';

  return {
    editing,
    ...(editing || writes(state)
      ? {
          overlay: undefined,
          mode: 'insert',
          ...(editing ? { pane: 'composer' } : before?.back),
        }
      : {}),
    drafts: { ...drafts, [at]: editing || commits ? drafts[at] || text : '' },
  };
};

const writing = (state: ChatState): Partial<ChatValues> => ({
  pane: 'composer',
  diff: state.editing && state.diff,
  agent: readsMember(state) ? undefined : state.agent,
});

const chatOpened = ({ key: before, drawn }: ChatValues, key?: string) => ({
  ...CHAT_OPENED,
  key,
  drawn: key === before ? drawn : {},
});

const outlivesChat = ({ overlay, target }: ChatValues, gone: readonly string[]) => {
  if (WINDOW_OVERLAYS.some((each) => each === overlay)) return true;

  const isMenu = overlay === 'chat-actions' || CHAT_PAGES.some((each) => each === overlay);

  return isMenu && target !== undefined && !gone.includes(target);
};

const withoutChats = (state: ChatState, gone: readonly string[]): Partial<ChatState> => {
  const { key, overlay, target, editing, leader, pane, selected } = state;
  const picked = state.picked.filter((each) => !gone.includes(each));

  if (key === undefined || !gone.includes(key)) return { picked };

  const isTodo = editing?.what === 'todo' || editing?.what === 'due';

  return {
    ...chatOpened(state),
    picked,
    leader,
    ...(isTodo ? { editing } : {}),
    ...(outlivesChat(state, gone) ? { overlay, target } : { overlay: overlay && 'gone' }),
    ...(pane === 'sidebar' ? { pane, selected: { sidebar: selected.sidebar } } : {}),
  };
};

type Change = Partial<ChatState> | ((state: ChatState) => Partial<ChatState>);

const landed = (set: SetChat) => (change: Change) =>
  set((state) => {
    const changed = typeof change === 'function' ? change(state) : change;

    const next = { ...state, ...changed };

    return { ...changed, ...landing(next, draftKeyOf(next)) };
  });

const fromTheEnd = ({ selected }: ChatValues): Partial<ChatValues> => ({
  pane: 'transcript',
  selected: { ...selected, transcript: undefined },
});

type PanelMoves = Pick<ChatState, 'showTab' | 'showDetails' | 'showSidebar' | 'toggleFocused'>;

const createPanels = (set: SetChat): PanelMoves => ({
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
    set(() => ({ sidebar, focused: false, pane: sidebar ? 'sidebar' : 'composer' })),
  toggleFocused: () =>
    set(({ focused, pane }) => ({
      focused: !focused,
      pane: pane === 'sidebar' || pane === 'details' ? 'composer' : pane,
    })),
});

export const createChatStore = ({ key, ...choices }: ChatStart) =>
  createStore<ChatState>()((setState) => {
    const set = landed(setState);

    return {
      ...CHAT_OPENED,
      key,
      ...createDrafts(set),
      ...createAttached(set),
      ...createSent(set),
      ...createViewed(set),
      ...createAsides(set),
      ...createSetup(set),
      ...createLineCursor(set),
      ...createList(set),
      ...createAlerts(set),
      ...choices,
      ...createVim(set),
      focused: false,
      latest: 0,
      size: { width: 0, height: 0 },
      drawn: {},
      resize: (size) => set({ size }),
      draws: (drawn) =>
        set(({ selected }) => ({
          drawn,
          selected: drawn.dock === false ? { ...selected, dock: undefined } : selected,
        })),
      toLatest: () => set(({ latest }) => ({ latest: latest + 1 })),
      openChat: (key, row) =>
        set((state) => ({
          ...chatOpened(state, key),
          ...(row ? { pane: 'dock', selected: { dock: row } } : {}),
        })),
      newChat: () => set(chatOpened),
      chatsGone: (keys) => set((state) => withoutChats(state, keys)),
      openAgent: (agent) =>
        set((state) => ({ ...fromTheEnd(state), agent, diff: undefined, overlay: undefined })),
      closeAgent: () => set((state) => ({ ...fromTheEnd(state), agent: undefined })),
      openDock: () => set({ pane: 'dock', agent: undefined, diff: undefined }),
      edit: (editing, text = '') => set((state) => edited(state, editing, text)),
      openDiff: (diff) =>
        set({
          diff,
          lineCursor: diff?.card ? { file: diff.path ?? '', card: diff.card } : undefined,
          agent: undefined,
          pane: diff ? 'transcript' : 'details',
        }),
      focus: (pane) =>
        set((state) => {
          const nowhere = pane === 'transcript' && state.key === undefined;

          return pane === 'composer' || nowhere ? writing(state) : { pane };
        }),
      write: () => set((state) => ({ ...writing(state), mode: 'insert' })),
      ...createPanels(set),
      open: (overlay, target) => set({ overlay, target }),
      openPage: (view) =>
        set(({ overlay, target }) => ({
          overlay: 'page',
          page: { view, under: { overlay, target } },
        })),
      closePage: () =>
        set(({ page }) => ({
          overlay: page?.under.overlay,
          target: page?.under.target,
          page: undefined,
        })),
      setLeader: (leader) => set({ leader }),
      fold: (rows) => set(({ folds }) => ({ folds: { ...folds, ...rows } })),
      select: (pane, id) => set(({ selected }) => ({ selected: { ...selected, [pane]: id } })),
    };
  });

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
}: Pick<ChatState, 'key' | 'agent'> & { editing?: Pick<Editing, 'what' | 'id'> }) => {
  if (editing?.what === 'todo' || editing?.what === 'due') {
    return `edit/${editing.what}/${editing.id ?? ''}`;
  }

  if (editing) return `${key ?? NEW_CHAT_DRAFT}/edit/${editing.what}/${editing.id ?? ''}`;

  if (key === undefined) return NEW_CHAT_DRAFT;

  return agent ? `${key}/${agent}` : key;
};
