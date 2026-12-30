import * as z from 'zod/mini';

import { letStopAlone } from '~/server/vm-models/stops-alone';

// oxlint-disable-next-line visor/comments -- Bun would read the project's own .env and bunfig.toml if it started there, so it moves after, as what it starts runs in the project
process.chdir(z.string().parse(process.env['VISOR_VM_FOLDER']));

letStopAlone();

await import('../../../serve');
