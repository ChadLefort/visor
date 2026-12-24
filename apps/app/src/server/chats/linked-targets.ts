import { modelReference } from '@visor/shared/models/model-options';
import type { InstanceAnswer } from '@visor/shared/workflow/orchestration';

import { createPromiseCache, within } from '~/server/cache/promises';
import type { TargetInstance, Targets } from '~/server/chats/targets-section';
import { repositoryIdentity } from '~/server/git/repository-identity';
import type { LinkService } from '~/server/link/service';
import { modelOption } from '~/server/models/agent';
import type { ApplicationModelState } from '~/server/models/application-models';

export type InstancesFor = (
  repository: string,
  asked: (url: string) => boolean,
) => Promise<InstanceAnswer[]>;

type TargetsDependencies = {
  link: () => Pick<LinkService, 'peers' | 'linkedNow'>;
  listed: () => { places: string[]; vms: string[] };
  modelState: Pick<ApplicationModelState, 'initialize' | 'availableModels'>;
  instancesFor: InstancesFor;
};

type LinkedFacts = Omit<TargetInstance, 'name'>;

const WAIT_MS = 150;

const repositoryAnswers = async (
  instancesFor: InstancesFor,
  project: string | undefined,
  online: ReadonlySet<string>,
) => {
  const repository = project && online.size > 0 && (await repositoryIdentity(project));

  return new Map(
    (repository ? await instancesFor(repository, (url) => online.has(url)) : []).map((answer) => [
      answer.url,
      answer,
    ]),
  );
};

/**
 * What the linked instances last said, by address. One that's slow or just fell asleep holds up
 * only a project's first read: later ones settle for the answer before while it's asked again.
 */
const createLinkedFacts = ({
  link,
  instancesFor,
}: Pick<TargetsDependencies, 'link' | 'instancesFor'>) => {
  const reads = createPromiseCache<string | undefined, Map<string, LinkedFacts>>({
    ttlMs: 0,
    maxEntries: Infinity,
    cacheErrors: true,
    lastGood: true,
  });

  const read = async (project: string | undefined) => {
    const entries = await link().linkedNow();

    const online = new Set(
      entries
        .filter(({ error, unreadable }) => !error || unreadable)
        .map(({ instance }) => instance.url),
    );

    const repositories = await repositoryAnswers(instancesFor, project, online);

    return new Map(
      entries.map(({ instance: { url }, items, commands = 0, error }): [string, LinkedFacts] => {
        const answer = repositories.get(url);
        const running = items.filter((item) => item.status === 'running').length + commands;

        return [
          url,
          {
            online: online.has(url),
            ...(answer ? { repository: answer.repository, canClone: answer.canClone } : {}),
            ...(error ? {} : { busy: running > 0 }),
          },
        ];
      }),
    );
  };

  return (project: string | undefined) => {
    const reading = reads.read(project, () => read(project));
    const last = reads.last(project);

    return last ? within(reading, WAIT_MS, last.value) : reading;
  };
};

export const createTargets = ({
  link,
  listed,
  modelState,
  instancesFor,
}: TargetsDependencies): Targets => {
  const linkedFacts = createLinkedFacts({ link, instancesFor });

  return async (project) => {
    await modelState.initialize();

    const [facts, models] = await Promise.all([linkedFacts(project), modelState.availableModels()]);

    const { places, vms } = listed();

    const inReach = places.map((name) => ({ name, online: true }));

    const linked = link()
      .peers()
      .map(({ name, url }) => ({ name, ...(facts.get(url) ?? { online: false }) }));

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
