import { json, securityHeaders } from '~/lib/http/response.server';
import type { LinkedRunBundleRequest } from '~/server/orchestration/linked-runs';
import type { Guest } from '~/server/vm-visors/guest';
import { GUEST_RUN_BUNDLES_PATH } from '~/server/vm-visors/guest-route';

import type { Caller } from './passed';
import { orRefused } from './refusals';

export const guestBundle = async (
  reach: () => Promise<Guest>,
  asked: { caller: Caller; request: LinkedRunBundleRequest },
) => {
  const got = await orRefused(
    reach().then((guest) =>
      guest.request(GUEST_RUN_BUNDLES_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(asked),
      }),
    ),
  );

  if ('refused' in got) return json(404, { error: got.refused });

  return new Response(got.body, {
    status: got.status,
    headers: {
      ...securityHeaders(),
      'Content-Type': got.headers.get('Content-Type') ?? 'application/octet-stream',
    },
  });
};
