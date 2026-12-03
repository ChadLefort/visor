import type {
  DeployAppKind,
  DeployDispatch,
  DeployJsonEvent,
  DeployRun,
  DeploySelection,
} from '@visor/shared/cli/deploy';

import type { CliCapabilitiesReader } from '~/server/cli/capabilities';
import type { CliInUse } from '~/server/cli/executable';
import type { DeployJson } from '~/server/deploy/deploy';

const REPO = 'aperture/chamber-api';

const APPS = ['db', 'api', 'worker', 'webhooks', 'admin'];

const KINDS: Record<string, DeployAppKind> = {
  db: 'database',
  api: 'api',
  worker: 'api',
  webhooks: 'api',
  admin: 'client',
};

const ENVS = ['prod', 'staging', 'qa'];

const PRODUCTION = ['prod'];

const TAGS = Array.from(
  { length: 20 },
  (_, index) => `3.${Math.floor((39 - index) / 5)}.${(39 - index) % 5}`,
);

const RUN_IDS = [8999, 9001, 9000];

const WORKFLOWS: Record<string, string> = {
  db: 'deploy-db.yml',
  admin: 'deploy-admin.yml',
};

const planOf = ({ groups, envs }: DeploySelection): DeployDispatch[] =>
  groups.flatMap(({ tag, apps }) =>
    envs.flatMap((env) =>
      APPS.filter((app) => apps.includes(app)).map((app) => {
        const workflow = WORKFLOWS[app] ?? 'deploy-service.yml';

        return {
          tag,
          env,
          apps: [app],
          workflow,
          command: `gh workflow run ${workflow} --repo ${REPO} --ref ${tag} --field environment=${env} --field app=${app}`,
        };
      }),
    ),
  );

const started: DeployRun[] = [];

export const demoDeploy: DeployJson = async (request, onLine) => {
  const send = (line: DeployJsonEvent) => onLine(line);

  if (request.action === 'options') {
    send({
      type: 'options',
      repo: REPO,
      apps: APPS,
      envs: ENVS,
      tags: TAGS,
      production: PRODUCTION,
      kinds: KINDS,
    });

    return;
  }

  if (request.action === 'runs') {
    send({ type: 'runs', runs: [...started].reverse() });

    return;
  }

  const plan = planOf(request);

  if (request.action === 'plan') {
    send({
      type: 'plan',
      dispatches: plan,
      production: plan.some((dispatch) => PRODUCTION.includes(dispatch.env)),
      migrations: plan.some((dispatch) => dispatch.apps.includes('db')),
    });

    return;
  }

  for (const [index, dispatch] of plan.entries()) {
    await Bun.sleep(400);

    const runId = RUN_IDS[index % RUN_IDS.length] ?? RUN_IDS[0];
    const url = `https://github.com/${REPO}/actions/runs/${runId}`;

    started.push({ ...dispatch, runId, url });
    send({ type: 'result', index, dispatch, status: 'dispatched', runId, url });
  }

  send({ type: 'done', dispatched: plan.length, failed: 0, stopped: false });
};

export const demoCliInUse = async (): Promise<CliInUse> => ({ source: 'bundled' });

export const demoCliCapabilities: CliCapabilitiesReader = async () => ({
  status: 'ready',
  cli: { id: 'demo', name: 'Visor', version: '0.0.0' },
  capabilities: ['workspaces', 'deploy'],
  others: [],
});
