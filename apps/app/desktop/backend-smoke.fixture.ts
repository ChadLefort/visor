import { smokeTestBackend } from './backend-smoke';

const [app] = process.argv.slice(2);

if (!app) throw new Error('Usage: backend-smoke.fixture.ts /absolute/app');

await smokeTestBackend(app);
