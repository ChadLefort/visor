import * as z from 'zod/mini';

// oxlint-disable-next-line visor/comments -- Claude Code tells its model the folder its process runs in
// Bun would read the project's own .env and bunfig.toml if it started there, so it moves after.
process.chdir(z.string().parse(process.env['VISOR_VM_FOLDER']));

await import('../../../serve');
