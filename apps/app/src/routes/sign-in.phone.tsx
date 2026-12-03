import { createFileRoute } from '@tanstack/react-router';
import { PkceCodeChallengeSchema } from '@visor/shared/auth/auth';
import { param, searchSchema } from '@visor/ui/search-params';

import { PhonePasskey } from '~/web/auth/PhonePasskey';

// oxlint-disable-next-line visor/comments
// The path is MOBILE_PASSKEY_PAGE, which the server sends the phone's sign-in browser to.
const PhonePasskeyRoute = () => <PhonePasskey codeChallenge={Route.useSearch().code_challenge} />;

export const Route = createFileRoute('/sign-in/phone')({
  validateSearch: searchSchema({ code_challenge: param(PkceCodeChallengeSchema) }),
  ssr: false,
  component: PhonePasskeyRoute,
});
