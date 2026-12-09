import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// oxlint-disable-next-line visor/comments -- Settings needs both server states to show
// Pi's mcp.json with a server whose binary is missing and one that answers, so Settings shows both.
// The missing binary has an absolute path in the demo HOME, so no PATH can supply it.
export const createDemoMcp = async ({ agentDir, home }: { agentDir: string; home: string }) => {
  await mkdir(agentDir, { recursive: true });
  await writeFile(
    join(agentDir, 'mcp.json'),
    JSON.stringify(
      {
        mcpServers: {
          'turret-control': {
            description: 'Aims and calibrates the chamber turrets.',
            command: join(home, '.local/bin/turret-mcp'),
          },
          'chamber-docs': {
            description: 'Test chamber layouts and safety notes.',
            command: process.execPath,
            args: [join(import.meta.dir, 'mcp-server.ts')],
          },
        },
      },
      null,
      2,
    ),
  );
};
