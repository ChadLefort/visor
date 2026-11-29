import { getTreeSitterClient } from '@opentui/core';

const client = getTreeSitterClient();

await client.initialize();

const { highlights } = await client.highlightOnce('const answer: number = 42;', 'typescript');

process.stdout.write(String(highlights?.length));
await client.destroy();
process.exit(0);
