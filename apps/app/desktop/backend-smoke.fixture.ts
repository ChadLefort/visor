import { smokeTestBackend } from './backend-smoke';

// An installer mid-smoke-run, for backend-smoke.test.ts to interrupt.
const [app] = process.argv.slice(2);

if (!app) throw new Error('Usage: backend-smoke.fixture.ts /absolute/app');

await smokeTestBackend(app);
