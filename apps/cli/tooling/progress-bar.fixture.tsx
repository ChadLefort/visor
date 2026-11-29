import { createTestRenderer } from '@opentui/core/testing';
import { createRoot } from '@opentui/react';
import { ProgressBar } from '@visor/cli-shared/views/ai-usage/ProgressBar';

// React's production build has no act(), so this renders through createRoot as the CLI does.
const { renderer, renderOnce, captureCharFrame } = await createTestRenderer({
  width: 20,
  height: 1,
});

createRoot(renderer).render(<ProgressBar percentage={42} width={10} />);

// The bar animates up to its value over 600 ms.
await Bun.sleep(800);
await renderOnce();
process.stdout.write(captureCharFrame().trim());
renderer.destroy();
process.exit(0);
