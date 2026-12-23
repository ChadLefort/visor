import { section } from '@earendil-works/pi-durable';
import { modelReference } from '@visor/shared/models/model-options';
import type { ThinkingLevel } from '@visor/shared/models/model-options';
import type { RunInstances } from '@visor/shared/workflow/orchestration';

import { readOwnedItem } from '~/server/workflow/documents';

type RunInstance = RunInstances['instances'][number];

export type TargetInstance = Pick<RunInstance, 'name' | 'online'> &
  Partial<Pick<RunInstance, 'repository' | 'canClone'>> & { busy?: boolean };

export type Targets = (project: string | undefined) => Promise<{
  instances: TargetInstance[];
  vms: string[];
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
    instance.busy === undefined ? undefined : instance.busy ? 'busy' : 'idle',
  ];

  return `${instance.name} (${facts.filter(Boolean).join(', ')})`;
};

// oxlint-disable-next-line visor/comments
// Tool descriptions can't change per conversation, so current targets go in a prompt section.
export const targetsSection = (targets: Targets) =>
  section('targets', async ({ agent, read, conversationId }, context) => {
    const { item } = await readOwnedItem(read, conversationId, context);
    const { instances, vms, models } = await targets(item?.sourceRepo);
    const own = agent.model && modelReference(agent.model.provider, agent.model.modelId);

    // The conversation's own model first, so the cap never hides it.
    const listed = [...models].sort(
      (first, second) => Number(second.model === own) - Number(first.model === own),
    );

    const lines = [
      instances.length &&
        `Linked Visor instances, for hand_off's and run's instance: ${capped(instances.map(instanceWords))}.`,
      vms.length &&
        `VMs, for hand_off's and run's instance: ${capped(vms.map((name) => `"${name}"`))}. Work there is on that VM's project and runs only Claude Code's models.`,
      listed.length && own && `This conversation runs on ${own}.`,
      listed.length &&
        `Models for hand_off's model, as provider/model and its thinking levels: ${capped(listed.map(({ model, name, thinkingLevels }) => `${model} ${name} [${thinkingLevels.join(', ')}]`))}.`,
    ].filter(Boolean);

    return lines.length ? lines.join('\n') : undefined;
  });
