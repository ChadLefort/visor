import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// oxlint-disable-next-line visor/comments -- Settings shows a server that answers and one whose binary is missing, by an absolute path so no PATH can supply it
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
