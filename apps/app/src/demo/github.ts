import type { GithubFetch } from '~/server/github/rest';

export const DEMO_REPO = 'aperture/test-chambers';

/** When the demo's agents opened their pull requests, which GitHub lists from then on. */
export const openedPulls = new Map<number, string>();

type DemoStep = { name: string; conclusion: string; lines: string[] };

export type DemoJob = { name: string; steps: DemoStep[] };

// Each step gets its own ten seconds, so the real log reader puts every line under its step.
const at = (step: number, second: number) =>
  new Date(Date.UTC(2026, 9, 20, 10, 0, step * 10 + second)).toISOString();

export const createDemoGithub =
  (jobs: Record<number, DemoJob>): GithubFetch =>
  async (path) => {
    const match = /^repos\/[\w.-]+\/[\w.-]+\/actions\/jobs\/(\d+)(\/logs)?$/.exec(path);
    const job = match ? jobs[Number(match[1])] : undefined;

    if (!job) return new Response(null, { status: 404 });

    if (match?.[2]) {
      return new Response(
        job.steps
          .flatMap((step, index) => step.lines.map((line) => `${at(index, 1)} ${line}`))
          .join('\n'),
      );
    }

    return Response.json({
      name: job.name,
      steps: job.steps.map((step, index) => ({
        number: index + 1,
        name: step.name,
        status: 'completed',
        conclusion: step.conclusion,
        started_at: at(index, 0),
        completed_at: at(index, 5),
      })),
    });
  };
