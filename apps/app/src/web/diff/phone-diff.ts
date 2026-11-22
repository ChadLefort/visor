import type { FileDiffMetadata } from '@pierre/diffs';
import type { QueryClient } from '@tanstack/react-query';
import { sentComments } from '@visor/editor/comments/snippets';
import type { DiffScope } from '@visor/shared/types';

import { diffComposing, phoneCommentMethods, phoneThreads } from '@/web/code/phone-comments';
import {
  type EditorMethod,
  PhoneInputs,
  type PhoneMessage,
  type PhoneMethods,
} from '@/web/code/phone-protocol';
import { createPhoneHost, type PhoneHost } from '@/web/commands/phone-host';
import { refreshDashboard } from '@/web/data/update-dashboard';

import type { DiffComments } from './comment-diff-threads';
import type { DiffSurface } from './DiffBrowser';
import { SCOPE_LABELS, SCOPES } from './scopes';

type Changes = Omit<Extract<PhoneMessage, { type: 'changes' }>, 'type'>;

type ChangedFile = Changes['files'][number];

const CHANGE: Record<FileDiffMetadata['type'], ChangedFile['change']> = {
  new: 'added',
  deleted: 'deleted',
  change: 'modified',
  'rename-pure': 'renamed',
  'rename-changed': 'renamed',
};

/** A changed file as the app lists it: its name over its folder, and how many lines came and went. */
export const changedFile = (file: FileDiffMetadata): ChangedFile => {
  const slash = file.name.lastIndexOf('/');

  return {
    path: file.name,
    name: file.name.slice(slash + 1),
    folder: slash > 0 ? file.name.slice(0, slash) : undefined,
    from: file.prevName === file.name ? undefined : file.prevName,
    change: CHANGE[file.type],
    added: file.hunks.reduce((sum, hunk) => sum + hunk.additionLines, 0),
    removed: file.hunks.reduce((sum, hunk) => sum + hunk.deletionLines, 0),
  };
};

/** What the diff does at the app's asking: show a file or a thread's lines, compare another way. */
type DiffActions = {
  showFile: (path: string) => void;
  reveal: (id: string) => void;
  scope: (scope: DiffScope) => void;
  refresh: () => Promise<unknown>;
};

/** Actions a part of the page hands over while it's up, and lets go of after. */
const held = <Actions>() => {
  let actions: Actions | undefined;

  return {
    get: () => actions,
    handle: (given: Actions) => {
      actions = given;

      return () => {
        if (actions === given) actions = undefined;
      };
    },
  };
};

/**
 * A conversation's diff as the iPhone app hosts it, one for the page: the app's sheets in place of the
 * comment cards and box, its title menu in place of the file tree, and its own menu for the
 * comparison, with the calls the app makes, served once the page is in it.
 */
export const phoneDiff = (
  client: QueryClient,
  key: string,
  host: PhoneHost = createPhoneHost(globalThis),
) => {
  const browser = held<Pick<DiffActions, 'showFile' | 'reveal'>>();
  const view = held<Pick<DiffActions, 'scope' | 'refresh'>>();
  let changes: Changes = {
    scope: 'working',
    scopes: SCOPES.map((id) => ({ id, label: SCOPE_LABELS[id].full })),
    files: [],
  };

  const showChanges = (next: Partial<Changes>) => {
    changes = { ...changes, ...next };
    host.report({ type: 'changes', ...changes });
  };

  const surface: DiffSurface = {
    compose: (folder, comment) => host.tell(diffComposing(client, key, folder, comment)),
    open: (ids) => host.tell({ type: 'open', ids: [...ids] }),
    pick: (active) => showChanges({ active }),
    handle: browser.handle,
  };

  const served: Omit<PhoneMethods, 'run' | EditorMethod> = {
    ...phoneCommentMethods(client, ({ id }) => {
      if (id) browser.get()?.reveal(id);
    }),
    refresh: () => Promise.all([refreshDashboard(client), view.get()?.refresh()]),
    showFile: (input) => browser.get()?.showFile(PhoneInputs.showFile.parse(input).path),
    scope: (input) => view.get()?.scope(PhoneInputs.scope.parse(input)),
  };

  return {
    surface,
    /** The comparison and the files it changed, each time they change. */
    show: (scope: DiffScope, files: readonly FileDiffMetadata[]) =>
      showChanges({ scope, files: files.map(changedFile) }),
    /** The threads on the diff's lines, each time they change, and every sent comment in its folder. */
    showComments: (folder: string, { sent, agent }: DiffComments) =>
      host.report({
        type: 'comments',
        folder,
        threads: phoneThreads({
          sent: sent.map(({ card }) => card),
          agent: agent.map(({ card }) => card),
        }),
        kept: sentComments(folder),
      }),
    handle: view.handle,
    serve: () => host.serve(served),
  };
};

export type PhoneDiff = ReturnType<typeof phoneDiff>;
