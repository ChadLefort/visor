import type { Extension, Registry } from '@earendil-works/pi-durable';
import type { ToolInfo } from '@visor/shared/capabilities';
import { offeredByVisor, toolInfo } from '@visor/shared/tool-catalog';

// The tools Settings turned off, less the ones a conversation can't do without.
const turnedOff = (disabled: readonly string[]) =>
  new Set(disabled.filter((name) => !toolInfo(name)?.required));

/** The tools of these extensions that Settings left on. */
export const enabledTools = (
  extensions: readonly Extension[],
  disabled: readonly string[] = [],
) => {
  const off = turnedOff(disabled);

  return extensions.flatMap((extension) =>
    (extension.tools ?? []).filter(({ name }) => !off.has(name)),
  );
};

/** Installs every extension without the tools Settings turned off. Installing again replaces them. */
export const installExtensions = (
  registry: Registry,
  extensions: readonly Extension[],
  disabled: readonly string[] = [],
) => {
  const off = turnedOff(disabled);

  for (const extension of extensions)
    registry.install(
      extension.tools && off.size
        ? { ...extension, tools: extension.tools.filter((tool) => !off.has(tool.name)) }
        : extension,
    );
};

// Only tools the model calls: helpers that only scripts call, like code mode's, stay out of the list,
// and so do the ones Visor offers where they apply, which are always on.
export const toolCatalog = (extensions: readonly Extension[]): ToolInfo[] =>
  extensions.flatMap((extension) =>
    (extension.tools ?? [])
      .filter((tool) => (tool.callers?.includes('model') ?? true) && !offeredByVisor(tool.name))
      .map((tool) => ({
        name: tool.name,
        description: tool.description,
        required: toolInfo(tool.name)?.required ?? false,
        deferred: tool.deferred ?? false,
        // As the model gets it, and as the context's breakdown counts it.
        tokens: Math.ceil(
          JSON.stringify({
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          }).length / 4,
        ),
      })),
  );
