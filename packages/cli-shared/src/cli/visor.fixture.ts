import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { defineCommand } from 'citty';

import { AI_USAGE_DEFAULTS } from '../features/ai-usage/config';
import { genericProvider } from '../managed/generic-provider';
import { runVisor } from './visor';

// A visor built outside this repository, as its entry composes one from the packages alone: a
// provider for the repositories it claims, a command of its own, deploys and one more capability.
await runVisor({
  id: 'outside',
  name: 'Acme',
  version: '9.1.0',
  definition: async () => ({ sections: [], views: {}, worktree: { label: 'Worktree' } }),
  loadConfig: () => ({
    environments: ['local'],
    process_matchers: [],
    ai_usage: AI_USAGE_DEFAULTS,
  }),
  status: () => ({ agentDirs: [], envFiles: [] }),
  commands: async () => ({
    hello: defineCommand({
      meta: { description: 'Say hello from the outside visor' },
      run: () => {
        process.stdout.write('hello from outside\n');
      },
    }),
  }),
  skills: () => [
    {
      name: 'outside-cli',
      files: {
        'SKILL.md':
          '---\nname: outside-cli\ndescription: Use the Acme visor.\n---\n\n# outside-cli\n',
        'references/extra.md': 'Acme details.\n',
      },
    },
  ],
  providers: {
    claimed: [
      {
        claims: (repository) => existsSync(join(repository, 'outside.json')),
        load: async () => ({ name: 'outside', services: [], launches: () => [] }),
      },
    ],
    generic: async () => genericProvider,
  },
  deployJson: async () => {
    process.stdout.write(`${JSON.stringify({ type: 'done', from: 'outside' })}\n`);

    return 0;
  },
  capabilities: ['phone'],
});
