import type { QueryClient } from '@tanstack/react-query';
import type { EditorSurface } from '@visor/editor/host';

import { createPhoneHost } from '~/web/phone-host/phone-host';
import type { PhoneHost } from '~/web/phone-host/phone-host';

import { phoneCommentMethods, phoneComments } from './phone-comments';
import { PhoneInputs } from './phone-protocol';
import type { DiffMethod, GitFileMethod, HostMethod, PhoneMethods } from './phone-protocol';
import { phoneTabs } from './phone-tabs';

type PhoneEditorOptions = {
  inlineComments: boolean;
  host?: PhoneHost;
  open?: {
    folder: (folder: string, file?: string, line?: number) => void;
    file: (path: string, line?: number) => void;
  };
};

export const phoneEditor = (
  client: QueryClient,
  reveal: (line: number) => void,
  { inlineComments, host = createPhoneHost(globalThis), open }: PhoneEditorOptions,
) => {
  const { tabs, methods } = phoneTabs(host, open?.file);

  const surface: EditorSurface = {
    comments: phoneComments(client, host, inlineComments),
    tabs,
    movePane: (action) => host.tell({ type: 'key', action }),
    history: (folder, steps) => host.report({ type: 'history', folder, ...steps }),
    files: {
      unavailable: (folder, path, reason) =>
        host.report({ type: 'unavailable', folder, path, reason }),
      reveal: (folder, path) => host.tell({ type: 'reveal', folder, path }),
    },
  };

  const served: Omit<PhoneMethods, HostMethod | DiffMethod | GitFileMethod> = {
    ...phoneCommentMethods(client, ({ line }) => reveal(line)),
    ...methods,
    openFolder: (input: unknown) => {
      const { folder, file, line } = PhoneInputs.openFolder.parse(input);

      open?.folder(folder, file, line);
    },
  };

  return { surface, serve: () => host.serve(served), stop: host.stop };
};
