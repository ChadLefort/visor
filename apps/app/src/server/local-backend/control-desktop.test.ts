import { expect, it } from 'bun:test';

import type { LaunchTiming } from '../runtime/launch-timing';
import { startControlFixture } from './control.fixture';

it("hands the launcher's times to the backend, and only known steps and numbers", async () => {
  const received: LaunchTiming[] = [];
  const { client } = await startControlFixture({ launchTiming: (timing) => received.push(timing) });

  await client.reportLaunch({ steps: [['window', 240]], loginShell: 600 });
  expect(received).toEqual([{ steps: [['window', 240]], loginShell: 600 }]);

  const junk = { steps: [['/Users/owner/secret', 1]] } as unknown as LaunchTiming;

  await expect(client.reportLaunch(junk)).rejects.toThrow();
  expect(received).toHaveLength(1);
});
