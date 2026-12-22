import { createTestRenderer } from '@opentui/core/testing';
import { createRoot } from '@opentui/react';
import { ProgressBar } from '@visor/cli-shared/components/ProgressBar';

const PERCENTAGE = 42;
const POLL_MS = 16;
const LIMIT_MS = 5000;

// React's production build has no act(), so this renders through createRoot as the CLI does.
const { renderer, renderOnce, captureCharFrame } = await createTestRenderer({
  width: 20,
  height: 1,
});

createRoot(renderer).render(<ProgressBar percentage={PERCENTAGE} width={10} color="#ffffff" />);

const deadline = Date.now() + LIMIT_MS;
let frame = '';

// oxlint-disable-next-line visor/comments -- a build without effects never animates
// The bar animates up to its value, so a build that drops effects never gets there.
while (!frame.endsWith(`${PERCENTAGE}%`) && Date.now() < deadline) {
  await Bun.sleep(POLL_MS);
  await renderOnce();
  frame = captureCharFrame().trim();
}

process.stdout.write(frame);
renderer.destroy();
process.exit(0);
