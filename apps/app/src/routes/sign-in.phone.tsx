import { createFileRoute } from '@tanstack/react-router';
import { MobileSignInMethodSchema, PkceCodeChallengeSchema } from '@visor/shared/auth/auth';
import { MobileLoopbackCallbackSchema } from '@visor/shared/auth/mobile-callback';
import { param, searchSchema } from '@visor/ui/search-params';

import { PhoneSignIn } from '~/web/auth/PhoneSignIn';

const PhoneSignInRoute = () => {
  const { code_challenge, callback, method } = Route.useSearch();

  return <PhoneSignIn codeChallenge={code_challenge} callback={callback} method={method} />;
};

export const Route = createFileRoute('/sign-in/phone')({
  validateSearch: searchSchema({
    code_challenge: param(PkceCodeChallengeSchema),
    callback: param(MobileLoopbackCallbackSchema),
    method: param(MobileSignInMethodSchema),
  }),
  ssr: false,
  component: PhoneSignInRoute,
});
