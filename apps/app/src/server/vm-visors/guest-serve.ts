import * as z from 'zod/mini';

import { letStopAlone } from '~/server/vm-models/stops-alone';

// oxlint-disable-next-line visor/comments -- why the process moves instead of starting in the project
// What it starts runs in the project unless told otherwise. Bun would read the project's own .env and bunfig.toml if it started there, so it moves after.
process.chdir(z.string().parse(process.env['VISOR_VM_FOLDER']));

letStopAlone();

await import('../../../serve');
