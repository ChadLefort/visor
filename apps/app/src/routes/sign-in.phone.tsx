import { createFileRoute } from '@tanstack/react-router';
import { PkceCodeChallengeSchema } from '@visor/shared/auth/auth';
import { param, searchSchema } from '@visor/ui/search-params';

import { PhonePasskey } from '~/web/auth/PhonePasskey';

const PhonePasskeyRoute = () => <PhonePasskey codeChallenge={Route.useSearch().code_challenge} />;

export const Route = createFileRoute('/sign-in/phone')({
  validateSearch: searchSchema({ code_challenge: param(PkceCodeChallengeSchema) }),
  ssr: false,
  component: PhonePasskeyRoute,
});
