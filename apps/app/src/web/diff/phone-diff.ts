import type { FileDiffMetadata } from '@pierre/diffs';
import type { QueryClient } from '@tanstack/react-query';
import { isDiffScope, scopeOptions } from '@visor/shared/diff-scopes';
import type { DiffScope } from '@visor/shared/types';

import { diffComposing, phoneCommentMethods, phoneThreads } from '@/web/code/phone-comments';
import {
  type EditorMethod,
  type GitFileMethod,
  PhoneInputs,
  type PhoneMessage,
  type PhoneMethods,
} from '@/web/code/phone-protocol';
import { createPhoneHost, held, type PhoneHost } from '@/web/commands/phone-host';
import { refreshDashboard } from '@/web/data/update-dashboard';

import type { DiffComments } from './comment-diff-threads';
import type { DiffSurface } from './DiffBrowser';
import { DEFAULT_SCOPE, scopeLabels } from './scopes';

type Changes = Omit<Extract<PhoneMessage, { type: 'changes' }>, 'type'>;

type ChangedFile = Changes['files'][number];

const CHANGE: Record<FileDiffMetadata['type'], ChangedFile['change']> = {
  new: 'added',
  deleted: 'deleted',
  change: 'modified',
  'rename-pure': 'renamed',
  'rename-changed': 'renamed',
};

const scopeChoices = (scope: DiffScope) =>
  scopeOptions(scope).map((id) => ({ id, label: scopeLabels(id).full }));

/** A changed file as the app's tree shows it: how it changed and how many lines came and went. */
export const changedFile = (file: FileDiffMetadata): ChangedFile => ({
  path: file.name,
  from: file.prevName === file.name ? undefined : file.prevName,
  change: CHANGE[file.type],
  added: file.hunks.reduce((sum, hunk) => sum + hunk.additionLines, 0),
  removed: file.hunks.reduce((sum, hunk) => sum + hunk.deletionLines, 0),
});

/** What the diff does at the app's asking: show a file or a thread's lines, compare another way. */
type DiffActions = {
  showFile: (path: string) => void;
  reveal: (id: string) => void;
  scope: (scope: DiffScope) => void;
  refresh: () => Promise<unknown>;
  sendReview: () => void;
};

/**
 * A conversation's diff as the iPhone app hosts it, one for the page: the app's sheets in place of the
 * comment cards and box, its changed files' tree in place of the page's, and its own menu for the
 * comparison, with the calls the app makes, served once the page is in it.
 */
export const phoneDiff = (
  client: QueryClient,
  key: string,
  host: PhoneHost = createPhoneHost(globalThis),
) => {
  const browser = held<Pick<DiffActions, 'showFile' | 'reveal'>>();
  const view = held<Pick<DiffActions, 'scope' | 'refresh'>>();
  const review = held<Pick<DiffActions, 'sendReview'>>();
  let changes: Changes = {
    scope: DEFAULT_SCOPE,
    scopes: scopeChoices(DEFAULT_SCOPE),
    files: [],
  };

  const showChanges = (next: Partial<Changes>) => {
    changes = { ...changes, ...next };
    host.report({ type: 'changes', ...changes });
  };

  const surface = {
    compose: (folder, comment) => host.tell(diffComposing(client, key, folder, comment)),
    open: (ids) => host.tell({ type: 'open', ids: [...ids] }),
    pick: (active) => showChanges({ active }),
    handle: browser.handle,
  } satisfies DiffSurface;

  const served: Omit<PhoneMethods, 'run' | EditorMethod | GitFileMethod> = {
    ...phoneCommentMethods(client, ({ id }) => {
      if (id) browser.get()?.reveal(id);
    }),
    refresh: () => Promise.all([refreshDashboard(client), view.get()?.refresh()]),
    showFile: (input) => browser.get()?.showFile(PhoneInputs.showFile.parse(input).path),
    scope: (input) => {
      const scope = PhoneInputs.scope.parse(input);

      if (isDiffScope(scope)) view.get()?.scope(scope);
    },
    sendReview: () => review.get()?.sendReview(),
  };

  return {
    surface,
    /** The comparison, the ones to pick from and the files it changed, each time they change. */
    show: (scope: DiffScope, files: readonly FileDiffMetadata[], unavailable?: string) =>
      showChanges({
        scope,
        scopes: scopeChoices(scope),
        files: files.map(changedFile),
        unavailable,
      }),
    /** The threads on the diff's lines, each time they change. */
    showComments: (folder: string, { sent, agent }: DiffComments) =>
      host.report({
        type: 'comments',
        folder,
        threads: phoneThreads({
          sent: sent.map(({ card }) => card),
          agent: agent.map(({ card }) => card),
        }),
      }),
    handle: view.handle,
    /** Sending the review, which the app's own button asks for in place of the page's footer. */
    handleReview: review.handle,
    /** How many comments the review holds, each time that changes. */
    showReview: (drafts: number) => host.report({ type: 'review', drafts }),
    serve: () => host.serve(served),
  };
};

export type PhoneDiff = ReturnType<typeof phoneDiff>;
