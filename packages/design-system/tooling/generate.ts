import { writeFile } from 'node:fs/promises';

import { designSystem, TOKENS_JSON } from './tokens';

await writeFile(TOKENS_JSON, designSystem());
console.log(`Wrote ${TOKENS_JSON}`);
