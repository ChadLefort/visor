import { resolve } from 'node:path';

import { buildExtension } from './packaging/extension';

await buildExtension(resolve(import.meta.dir, 'dist'));
