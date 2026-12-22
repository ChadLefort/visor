import type { GitFileChange } from '@visor/shared/git/git';

import { PhoneInputs } from '~/web/code/phone-protocol';
import type { GitLayout, PhoneMessage } from '~/web/code/phone-protocol';
import { createPhoneHost, held } from '~/web/phone-host/phone-host';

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
  layout?: (layout: GitLayout) => void;
  showFile?: (path: string) => void;
};

export const phoneGit = () => {
  const host = createPhoneHost(globalThis);
  const page = held<PageActions>();

  return {
    handle: page.handle,
    report: (message: Extract<PhoneMessage, { type: 'commit' | 'gitFile' }>) =>
      host.report(message),
    serve: () =>
      host.serve({
        refresh: () => page.get()?.refresh(),
        side: (input) => page.get()?.side?.(PhoneInputs.side.parse(input)),
        layout: (input) => page.get()?.layout?.(PhoneInputs.layout.parse(input)),
        showFile: (input) => page.get()?.showFile?.(PhoneInputs.showFile.parse(input).path),
      }),
    stop: host.stop,
  };
};
