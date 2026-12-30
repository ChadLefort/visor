import type { FileDiffMetadata } from '@pierre/diffs';
import type { QueryClient } from '@tanstack/react-query';
import type { CodeComment } from '@visor/shared/code/comments';
import {
  DEFAULT_SCOPE,
  isDiffScope,
  scopeLabels,
  scopeOptions,
} from '@visor/shared/git/diff-scopes';
import type { DiffScope } from '@visor/shared/git/diff-scopes';

import {
  conversationsFor,
  diffComposing,
  phoneCommentMethods,
  phoneThreads,
  writtenComment,
} from '~/web/code/phone-comments';
import { PhoneInputs } from '~/web/code/phone-protocol';
import type {
  EditorMethod,
  GitFileMethod,
  HostMethod,
  PhoneMessage,
  PhoneMethods,
} from '~/web/code/phone-protocol';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { createPhoneHost, held } from '~/web/phone-host/phone-host';
import type { PhoneHost } from '~/web/phone-host/phone-host';

import type { DiffComments } from './comment-diff-threads';
import type { DiffSurface } from './DiffBrowser';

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

const changedFile = (file: FileDiffMetadata): ChangedFile => ({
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
  addToReview: (comment: CodeComment) => void;
  sendReview: () => void;
};

type PhoneDiffOptions = { inlineComments: boolean; host?: PhoneHost };

export const phoneDiff = (
  client: QueryClient,
  key: string,
  { inlineComments, host = createPhoneHost(globalThis) }: PhoneDiffOptions,
) => {
  const browser = held<Pick<DiffActions, 'showFile' | 'reveal'>>();
  const view = held<Pick<DiffActions, 'scope' | 'refresh'>>();
  const review = held<Pick<DiffActions, 'addToReview' | 'sendReview'>>();
  let changes: Changes = {
    scope: DEFAULT_SCOPE,
    scopes: scopeChoices(DEFAULT_SCOPE),
    files: [],
  };

  const showChanges = (next: Partial<Changes>) => {
    changes = { ...changes, ...next };
    host.report({ type: 'changes', ...changes });
  };

  const sheets: Pick<DiffSurface, 'compose' | 'open'> = {
    compose: (directory, comment) => host.tell(diffComposing(client, key, directory, comment)),
    open: (ids) => host.tell({ type: 'open', ids: [...ids] }),
  };

  const surface: DiffSurface = {
    ...(inlineComments ? {} : sheets),
    pick: (active) => showChanges({ active }),
    handle: browser.handle,
  };

  const served: Omit<PhoneMethods, HostMethod | EditorMethod | GitFileMethod> = {
    ...phoneCommentMethods(client, ({ id }) => {
      if (id) browser.get()?.reveal(id);
    }),
    refresh: () => Promise.all([refreshDashboard(client), view.get()?.refresh()]),
    showFile: (input) => browser.get()?.showFile(PhoneInputs.showFile.parse(input).path),
    scope: (input) => {
      const scope = PhoneInputs.scope.parse(input);

      if (isDiffScope(scope)) view.get()?.scope(scope);
    },
    addToReview: (input) => review.get()?.addToReview(writtenComment(input)),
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
    showComments: (directory: string, { sent, agent }: DiffComments) => {
      const spots = new Map(
        [...sent, ...agent].map(({ card, spot: { side, line } }) => [
          card.comment.id,
          { side, line },
        ]),
      );

      host.report({
        type: 'comments',
        folder: directory,
        threads: phoneThreads({
          sent: sent.map(({ card }) => card),
          agent: agent.map(({ card }) => card),
        }).map((thread) => ({ ...thread, spot: spots.get(thread.id) })),
        conversations: conversationsFor(client, directory, key),
      });
    },
    handle: view.handle,
    handleReview: review.handle,
    showReview: (drafts: number) => host.report({ type: 'review', drafts }),
    serve: () => host.serve(served),
    stop: host.stop,
  };
};

export type PhoneDiff = ReturnType<typeof phoneDiff>;
