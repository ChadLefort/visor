import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { InstanceOnlineSchema } from '@visor/shared/link/instances';
import * as z from 'zod/mini';

import type { ChatBackend } from '../backend/client';

type Instance = { url: string; name: string };

const SignInSchema = z.object({ url: z.string() });

const signedInPage = async (backend: ChatBackend, url: string, page: string) => {
  try {
    const signed = await backend.post(API_PATHS.linkSignIn, { url, next: page }, SignInSchema);

    return URL.parse(signed.url)?.origin === url ? signed.url : undefined;
  } catch {
    return undefined;
  }
};

const answers = (backend: ChatBackend, url: string) =>
  backend.get(withQuery(API_PATHS.instanceStatus, { url }), InstanceOnlineSchema).then(
    ({ online }) => online,
    () => false,
  );

export const useOpenThere = () => {
  const { chats } = useApp();
  const { toast } = useToast();

  return async ({ url, name }: Instance, page: string) => {
    const signedIn = await signedInPage(chats, url, page);

    if (!signedIn && !(await answers(chats, url))) {
      return toast(`${name} isn't answering.`, 'error');
    }

    try {
      await chats.browse(signedIn ?? `${url}${page}`);
      toast(`Opened on ${name}, in your browser.`, 'info');
    } catch {
      toast(`Couldn't open ${name} in your browser.`, 'error');
    }
  };
};
