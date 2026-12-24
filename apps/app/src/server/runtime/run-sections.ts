import { LiveDoc } from '@earendil-works/pi-durable';
import type { Extension, PromptSection } from '@earendil-works/pi-durable';

import { createPromiseCache } from '~/server/cache/promises';

// oxlint-disable-next-line visor/comments -- what these say moves on its own: other machines, other chats' memory, a window that connects
const RUN_SECTIONS = new Set([
  'targets',
  'claude-artifacts',
  'window-panes',
  'voice',
  'memory',
  'project_memory',
]);

const KEPT_SECTIONS = 500;

/**
 * Renders the sections that change by themselves once per run, so a tool call doesn't wait for them
 * and the prompt stays the same until the run ends. A run that moves to another model or folder, or
 * whose prompt a compaction cleared, gets them afresh.
 */
export const steadyRunSections = (extensions: readonly Extension[]): Extension[] => {
  const kept = createPromiseCache<string, string | undefined>({ maxEntries: KEPT_SECTIONS });

  const steady = (item: PromptSection): PromptSection => ({
    ...item,
    render: async (input, context) => {
      const { agent, conversationId, env, read, shown } = input;
      const live = await read.snapshot(LiveDoc, conversationId, context);

      return kept.read(
        JSON.stringify([conversationId, item.key, agent.model, env?.cwd]),
        async () => item.render(input, context),
        !live?.run?.turns || !Object.keys(shown).length,
      );
    },
  });

  return extensions.map((extension) =>
    extension.sections?.some(({ key }) => RUN_SECTIONS.has(key))
      ? {
          ...extension,
          sections: extension.sections.map((item) =>
            RUN_SECTIONS.has(item.key) ? steady(item) : item,
          ),
        }
      : extension,
  );
};
