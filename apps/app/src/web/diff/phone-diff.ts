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

export const changedFile = (file: FileDiffMetadata): ChangedFile => ({
  path: file.name,
  from: file.prevName === file.name ? undefined : file.prevName,
  change: CHANGE[file.type],
  added: file.hunks.reduce((sum, hunk) => sum + hunk.additionLines, 0),
  removed: file.hunks.reduce((sum, hunk) => sum + hunk.deletionLines, 0),
});

type DiffActions = {
  showFile: (path: string) => void;
  reveal: (id: string) => void;
  scope: (scope: DiffScope) => void;
  refresh: () => Promise<unknown>;
  sendReview: () => void;
};

/** A conversation's diff as the iPhone app hosts it: its sheets for comments, its tree for files, its menu for the comparison. */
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
    show: (scope: DiffScope, files: readonly FileDiffMetadata[], unavailable?: string) =>
      showChanges({
        scope,
        scopes: scopeChoices(scope),
        files: files.map(changedFile),
        unavailable,
      }),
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
    showReview: (drafts: number) => host.report({ type: 'review', drafts }),
    serve: () => host.serve(served),
  };
};

export type PhoneDiff = ReturnType<typeof phoneDiff>;
