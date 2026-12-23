import { loadRun } from '../results/record';
import { compareReport, runReport } from '../results/report';

const [label, other] = process.argv.slice(2);

if (!label) {
  throw new Error('Name a run: bun run evals:report <label> [<label to compare it with>]');
}

const run = await loadRun(label);

console.log(other ? compareReport(run, await loadRun(other)) : runReport(run));
