import { modelReference } from '@visor/shared/models/model-options';
import type { InstanceAnswer } from '@visor/shared/workflow/orchestration';

import type { Targets } from '~/server/chats/targets-section';
import { repositoryIdentity } from '~/server/git/repository-identity';
import { createInstanceStatus } from '~/server/instances/status';
import type { LinkService } from '~/server/link/service';
import { modelOption } from '~/server/models/agent';
import type { ApplicationModelState } from '~/server/models/application-models';

export type InstancesFor = (
  repository: string,
  asked: (url: string) => boolean,
) => Promise<InstanceAnswer[]>;

type TargetsDependencies = {
  link: () => Pick<LinkService, 'peers' | 'linkedNow' | 'peerFetch'>;
  listed: () => { places: string[]; vms: string[] };
  modelState: Pick<ApplicationModelState, 'initialize' | 'availableModels'>;
  instancesFor: InstancesFor;
};

const runningCounts = async (link: TargetsDependencies['link']) =>
  new Map(
    (await link().linkedNow()).flatMap(({ instance, items, commands, error }) =>
      error
        ? []
        : [
            [
              instance.url,
              items.filter((item) => item.status === 'running').length + (commands ?? 0),
            ],
          ],
    ),
  );

const repositoryAnswers = async (
  instancesFor: InstancesFor,
  project: string | undefined,
  online: Record<string, boolean>,
) => {
  const repository = project && (await repositoryIdentity(project));

  return new Map(
    (repository ? await instancesFor(repository, (url) => online[url]) : []).map((answer) => [
      answer.url,
      answer,
    ]),
  );
};

export const createTargets = ({
  link,
  listed,
  modelState,
  instancesFor,
}: TargetsDependencies): Targets => {
  const others = async () => link().peers();

  const status = createInstanceStatus(others, (url, init) => link().peerFetch(url, init));

  return async (project) => {
    await modelState.initialize();

    const online = await status.all();

    const [instances, models, running, repositories] = await Promise.all([
      others(),
      modelState.availableModels(),
      runningCounts(link),
      repositoryAnswers(instancesFor, project, online),
    ]);

    const { places, vms } = listed();

    const inReach = places.map((name) => ({ name, online: true }));

    const linked = instances.map(({ name, url }) => {
      const answer = repositories.get(url);
      const count = running.get(url);

      return {
        name,
        online: online[url] ?? false,
        ...(answer ? { repository: answer.repository, canClone: answer.canClone } : {}),
        ...(count === undefined ? {} : { busy: count > 0 }),
      };
    });

    return {
      instances: [...linked, ...inReach],
      vms,
      models: models.map((model) => ({
        model: modelReference(model.provider, model.id),
        name: model.name,
        thinkingLevels: modelOption(model).thinkingLevels,
      })),
    };
  };
};
