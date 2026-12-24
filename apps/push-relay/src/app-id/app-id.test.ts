import { expect, it } from 'bun:test';
import { join } from 'node:path';

import * as z from 'zod/mini';

const read = (path: string) => Bun.file(join(import.meta.dir, '../../../..', path)).text();

it('the site, the relay and the iPhone app name the same app', async () => {
  const relay = z
    .object({ vars: z.object({ APNS_TOPIC: z.string(), APP_ID: z.string() }) })
    .parse(Bun.JSONC.parse(await read('apps/push-relay/wrangler.jsonc'))).vars;

  const site: unknown = JSON.parse(
    await read('apps/site/public/.well-known/apple-app-site-association'),
  );

  const [, bundle] =
    /^VISOR_BUNDLE_ID = (\S+)$/m.exec(await read('packages/apple/Visor.xcconfig')) ?? [];

  expect(site).toEqual({ webcredentials: { apps: [relay.APP_ID] } });
  expect(relay.APNS_TOPIC).toBe(bundle ?? '');
  expect(relay.APP_ID).toEndWith(`.${relay.APNS_TOPIC}`);
});
