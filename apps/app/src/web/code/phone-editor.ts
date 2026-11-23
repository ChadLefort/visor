import type { QueryClient } from '@tanstack/react-query';
import type { EditorSurface } from '@visor/editor/host';

import { createPhoneHost, type PhoneHost } from '@/web/commands/phone-host';

import { phoneCommentMethods, phoneComments } from './phone-comments';
import type { DiffMethod, GitFileMethod, PhoneMethods } from './phone-protocol';
import { phoneTabs } from './phone-tabs';

/**
 * The editor as the iPhone app hosts it, one for the page: the app's sheets and title menu in place
 * of the cards and the tab row, and the calls the app makes, served once the page is in it.
 */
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

  return { surface, serve: () => host.serve(served) };
};
