import { installGitHooks } from './git-hooks/install';

const results = await installGitHooks(process.cwd());

if (results !== 'skipped') {
  for (const [name, result] of Object.entries(results)) {
    if (result === 'kept') {
      console.warn(`Kept an existing ${name} hook; Visor's checks are not installed there.`);
    }
  }
}
