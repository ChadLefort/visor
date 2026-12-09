import type { Extension, Registry } from '@earendil-works/pi-durable';
import type { ToolInfo } from '@visor/shared/tools/capabilities';
import { byToolOrder, offeredByVisor, toolInfo } from '@visor/shared/tools/tool-catalog';

import { tokensFor } from '~/server/models/tokens';

const turnedOff = (disabled: readonly string[]) =>
  new Set(disabled.filter((name) => !toolInfo(name)?.required));

export const enabledTools = (
  extensions: readonly Extension[],
  disabled: readonly string[] = [],
) => {
  const off = turnedOff(disabled);

  return extensions.flatMap((extension) =>
    (extension.tools ?? []).filter(({ name }) => !off.has(name)),
  );
};

export const installExtensions = (
  registry: Registry,
  extensions: readonly Extension[],
  disabled: readonly string[] = [],
) => {
  const off = turnedOff(disabled);
  const wanted = new Set(extensions.map((extension) => extension.name));

  for (const installed of registry.snapshot().installed()) {
    if (!wanted.has(installed.name)) registry.uninstall(installed);
  }

  for (const extension of extensions) {
    registry.install(
      extension.tools && off.size
        ? { ...extension, tools: extension.tools.filter((tool) => !off.has(tool.name)) }
        : extension,
    );
  }
};

// Only tools the model calls: helpers that only scripts call, like code mode's, stay out of the list,
// and so do the ones Visor offers where they apply, which are always on.
export const toolCatalog = (extensions: readonly Extension[]): ToolInfo[] =>
  extensions
    .flatMap((extension) => extension.tools ?? [])
    .filter((tool) => (tool.callers?.includes('model') ?? true) && !offeredByVisor(tool.name))
    .toSorted(byToolOrder)
    .map((tool) => ({
      name: tool.name,
      description: tool.description,
      required: toolInfo(tool.name)?.required ?? false,
      deferred: tool.deferred ?? false,
      tokens: tokensFor(
        JSON.stringify({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        }).length,
      ),
    }));
