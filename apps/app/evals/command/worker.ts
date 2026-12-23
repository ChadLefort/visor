import { join } from 'node:path';

import type { EvalCase } from '../chats/case';
import { runCase } from '../chats/run-case';
import { requireSandbox } from '../isolation/confined';
import { runFolders } from '../isolation/folders';
import { StopRun } from '../results/measure';
import { saveRun } from '../results/record';
import type { ChatResult, Run } from '../results/record';
import { pickCases } from './pick';
import { PlanSchema, SUITES } from './plan';
import type { Plan } from './plan';

type Job = { evalCase: EvalCase; rep: number; codemode: boolean };

const MODES = { on: [true], off: [false], both: [true, false] };

const jobsOf = (plan: Plan): Job[] => {
  const cases = pickCases(SUITES[plan.suite], plan);

  // oxlint-disable-next-line visor/comments -- Claude answers slower at some hours
  // Both modes of a case run next to each other, so a slow hour weighs on both.
  return Array.from({ length: plan.reps }, (_, rep) =>
    cases.flatMap((evalCase) =>
      MODES[plan.codemode].map((codemode) => ({ evalCase, rep, codemode })),
    ),
  ).flat();
};

const line = ({
  name,
  rep,
  codemode,
  problems,
  scripts,
  replies,
  calls,
  cost,
  seconds,
}: ChatResult) =>
  [
    problems.length ? 'WRONG' : 'right',
    `${name}-${rep}${codemode ? '' : '-off'}`.padEnd(28),
    `${replies} replies, ${calls.length} calls, ${scripts} scripts, $${cost.toFixed(3)}, ${seconds.toFixed(0)}s`,
    problems.join('; ').slice(0, 300),
  ].join(' ');

const createRunner = (plan: Plan) => {
  const { results, work } = runFolders(plan.label);
  const { label, model, commit } = plan;

  const run: Run = { label, model, commit, startedAt: new Date().toISOString(), chats: [] };

  const have = async ({ evalCase, rep, codemode }: Job) => {
    const id = `${evalCase.name}-${rep}${codemode ? '' : '-off'}`;

    const { result, messages } = await runCase(evalCase, {
      model,
      codemode,
      root: join(work, id),
      profile: join(results, id),
    });

    const chat = { name: evalCase.name, rep, codemode, ...result };

    run.chats.push(chat);
    console.log(line(chat));

    await Bun.write(join(results, `${id}.json`), JSON.stringify(messages, null, 1));
    await saveRun(run);
  };

  return { run, have };
};

await requireSandbox();

const plan = PlanSchema.parse(await Bun.stdin.json());
const jobs = jobsOf(plan);
const { run, have } = createRunner(plan);

await saveRun(run);

const workThrough = async () => {
  for (let job = jobs.shift(); job && !run.stopped; job = jobs.shift()) {
    try {
      await have(job);
    } catch (error) {
      if (!(error instanceof StopRun)) throw error;

      run.stopped = error.message;
      await saveRun(run);
    }
  }
};

await Promise.all(Array.from({ length: plan.atOnce }, workThrough));

process.exit(run.stopped ? 1 : 0);
