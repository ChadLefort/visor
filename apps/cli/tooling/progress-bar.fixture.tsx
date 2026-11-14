// fallow-ignore-file unused-file -- build.test.ts compiles this into a standalone executable.
import { testRender } from '@opentui/react/test-utils';
import { ProgressBar } from '@visor/cli-shared/views/ai-usage/ProgressBar';

// The native renderer sits outside act(), as in the deploy render driver.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });

const setup = await testRender(<ProgressBar percentage={42} width={10} />, {
  width: 20,
  height: 1,
});

// The bar animates up to its value over 600 ms.
await Bun.sleep(800);
await setup.renderOnce();
process.stdout.write(setup.captureCharFrame().trim());
setup.renderer.destroy();
process.exit(0);
