import { section } from '@earendil-works/pi-durable';
import { modelReference, type ThinkingLevel } from '@visor/shared/types';

/** The linked instances work can go to, and the models it can run on. */
export type Targets = () => Promise<{
  instances: { name: string; online: boolean }[];
  models: { model: string; name: string; thinkingLevels: ThinkingLevel[] }[];
}>;

const MAX_LENGTH = 1500;

// Short and capped: names and ids only, enough to pick from.
const capped = (items: string[]) => {
  const kept: string[] = [];

  for (const item of items) {
    if ([...kept, item].join('; ').length > MAX_LENGTH) break;

    kept.push(item);
  }

  const more = items.length - kept.length;

  return `${kept.join('; ')}${more ? `; and ${more} more not listed here, which work too` : ''}`;
};

/**
 * What `start_chat`'s `instance` and `model` and `delegate`'s `model` can name, read fresh for each
 * conversation, as tool descriptions can't change.
 */
export const targetsSection = (targets: Targets) =>
  section('targets', async ({ agent }) => {
    const { instances, models } = await targets();
    const own = agent.model && modelReference(agent.model.provider, agent.model.modelId);

    // The conversation's own model first, so the cap never hides it.
    const listed = [...models].sort(
      (first, second) => Number(second.model === own) - Number(first.model === own),
    );

    const lines = [
      instances.length &&
        `Linked Visor instances for start_chat's instance: ${capped(instances.map(({ name, online }) => `${name} (${online ? 'online' : 'offline'})`))}.`,
      listed.length && own && `This conversation runs on ${own}.`,
      listed.length &&
        `Models for start_chat's and delegate's model, as provider/model and its thinking levels: ${capped(listed.map(({ model, name, thinkingLevels }) => `${model} ${name} [${thinkingLevels.join(', ')}]`))}.`,
    ].filter(Boolean);

    return lines.length ? lines.join('\n') : undefined;
  });
