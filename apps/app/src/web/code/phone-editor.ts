import type { QueryClient } from '@tanstack/react-query';
import type { EditorSurface } from '@visor/editor/host';

import { createPhoneHost } from '~/web/phone-host/phone-host';
import type { PhoneHost } from '~/web/phone-host/phone-host';

import { phoneCommentMethods, phoneComments } from './phone-comments';
import type { DiffMethod, GitFileMethod, PhoneMethods } from './phone-protocol';
import { phoneTabs } from './phone-tabs';

export const phoneEditor = (
  client: QueryClient,
  reveal: (line: number) => void,
  host: PhoneHost = createPhoneHost(globalThis),
) => {
  const { tabs, methods } = phoneTabs(host);
  const surface: EditorSurface = { comments: phoneComments(client, host), tabs };

  const served: Omit<PhoneMethods, 'run' | DiffMethod | GitFileMethod> = {
    ...phoneCommentMethods(client, ({ line }) => reveal(line)),
    ...methods,
  };

  return { surface, serve: () => host.serve(served), stop: host.stop };
};
