import type { GitFileChange } from '@visor/shared/git';

import { PhoneInputs, type PhoneMessage } from '@/web/code/phone-protocol';
import { createPhoneHost, held, type PhoneHost } from '@/web/commands/phone-host';

import type { GitSide } from './git-api';

type ChangedFile = Extract<PhoneMessage, { type: 'commit' }>['files'][number];

const CHANGES: Record<GitFileChange['change'], ChangedFile['change']> = {
  added: 'added',
  untracked: 'added',
  copied: 'added',
  deleted: 'deleted',
  renamed: 'renamed',
  modified: 'modified',
  typechange: 'modified',
  conflicted: 'modified',
};

/** A commit's file as the app's Files sheet lists it. */
export const phoneFile = (file: GitFileChange): ChangedFile => ({
  path: file.path,
  ...(file.oldPath ? { from: file.oldPath } : {}),
  change: CHANGES[file.change],
  added: file.added ?? 0,
  removed: file.removed ?? 0,
});

type PageActions = {
  refresh: () => Promise<unknown>;
  side?: (side: GitSide) => void;
  showFile?: (path: string) => void;
};

/**
 * A changed file's diff or a commit, as the iPhone app hosts it under its own bar: the page reports
 * what it shows, and the app can read it again, switch the file's side or pick a commit's file.
 */
export const phoneGit = (host: PhoneHost = createPhoneHost(globalThis)) => {
  const page = held<PageActions>();

  return {
    handle: page.handle,
    report: (message: Extract<PhoneMessage, { type: 'commit' | 'gitFile' }>) =>
      host.report(message),
    serve: () =>
      host.serve({
        refresh: () => page.get()?.refresh(),
        side: (input) => page.get()?.side?.(PhoneInputs.side.parse(input)),
        showFile: (input) => page.get()?.showFile?.(PhoneInputs.showFile.parse(input).path),
      }),
  };
};
