import '@visor/testing/isolation/test-preload.fixture';

import { configureLogging } from './server/logging/logging';

process.env.VISOR_LOG_LEVEL ??= 'error';
await configureLogging();
