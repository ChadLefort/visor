import { section } from '@earendil-works/pi-durable';
import { modelReference } from '@visor/shared/types';
import type { ThinkingLevel } from '@visor/shared/types';
import type { RunInstances } from '@visor/shared/workflow/orchestration';

import { readOwnedItem } from '~/server/workflow/documents';

type RunInstance = RunInstances['instances'][number];

export type TargetInstance = Pick<RunInstance, 'name' | 'online'> &
  Partial<Pick<RunInstance, 'repository' | 'canClone'>> & { running?: number };

export type Targets = (project: string | undefined) => Promise<{
  instances: TargetInstance[];
  models: { model: string; name: string; thinkingLevels: ThinkingLevel[] }[];
}>;

const MAX_LENGTH = 1500;

const capped = (items: string[]) => {
  const kept: string[] = [];

  for (const item of items) {
    if ([...kept, item].join('; ').length > MAX_LENGTH) break;

    kept.push(item);
  }

  const more = items.length - kept.length;

  return `${kept.join('; ')}${more ? `; and ${more} more not listed here, which work too` : ''}`;
};

const repositoryWords = ({ repository, canClone }: TargetInstance) => {
  if (repository === 'has') return 'has this repository';

  if (repository !== 'missing') return undefined;

  return canClone ? 'can clone this repository' : "doesn't have this repository";
};

const instanceWords = (instance: TargetInstance) => {
  if (!instance.online) return `${instance.name} (offline)`;

  const facts = [
    'online',
    repositoryWords(instance),
    instance.running === undefined ? undefined : `${instance.running} running`,
  ];

  return `${instance.name} (${facts.filter(Boolean).join(', ')})`;
};

/**
 * What `start_chat`'s `instance` and `model` and `delegate`'s `model` can name, read fresh for each
 * conversation, as tool descriptions can't change.
 */
export const targetsSection = (targets: Targets) =>
  section('targets', async ({ agent, read, conversationId }, context) => {
    const { item } = await readOwnedItem(read, conversationId, context);
    const { instances, models } = await targets(item?.sourceRepo);
    const own = agent.model && modelReference(agent.model.provider, agent.model.modelId);

    // The conversation's own model first, so the cap never hides it.
    const listed = [...models].sort(
      (first, second) => Number(second.model === own) - Number(first.model === own),
    );

    const lines = [
      instances.length &&
        `Linked Visor instances, for start_chat's and run's instance: ${capped(instances.map(instanceWords))}.`,
      listed.length && own && `This conversation runs on ${own}.`,
      listed.length &&
        `Models for start_chat's and delegate's model, as provider/model and its thinking levels: ${capped(listed.map(({ model, name, thinkingLevels }) => `${model} ${name} [${thinkingLevels.join(', ')}]`))}.`,
    ].filter(Boolean);

    return lines.length ? lines.join('\n') : undefined;
  });
