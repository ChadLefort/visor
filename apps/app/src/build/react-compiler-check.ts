import { checkReactCompiler } from './react-compiler';

const started = performance.now();
const { files, diagnostics } = await checkReactCompiler();
const seconds = ((performance.now() - started) / 1000).toFixed(1);

for (const diagnostic of diagnostics) console.error(`${diagnostic}\n`);

if (diagnostics.length > 0) {
  console.error(`React Compiler: ${diagnostics.length} diagnostics the build would fail on.`);
  process.exit(1);
}

console.log(`React Compiler: ${files} modules compile cleanly (${seconds} s).`);
