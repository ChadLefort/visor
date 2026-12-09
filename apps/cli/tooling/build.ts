import { buildCli, bundleCli, cliTarget } from './cli-build';
import { checkCompiler } from './compiler';

const args = process.argv.slice(2);
const bundle = args[0] === '--bundle';
const [out, ...rest] = bundle ? args.slice(1) : args;

if (rest.length || (bundle && !out)) {
  throw new Error('Usage: build.ts [outfile], or build.ts --bundle <outdir>');
}

const target = cliTarget(process.env, out);

for (const { folders: directories, cwd } of target.preflight) {
  await checkCompiler(directories, cwd);
}

if (bundle) await bundleCli({ entrypoint: target.entrypoint, outdir: target.outfile });
else await buildCli(target);
