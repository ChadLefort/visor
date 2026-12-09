import type { Extension, ToolRegistration } from '@earendil-works/pi-durable';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

export const scriptedScreens = (extensions: readonly Extension[], codemode: boolean) =>
  codemode
    ? extensions.map((extension) => ({
        ...extension,
        tools: extension.tools?.map((tool): ToolRegistration => {
          if (tool.name !== TOOL_NAMES.screen) return tool;

          const { deferred: _deferred, ...scripted } = tool;

          return scripted;
        }),
      }))
    : extensions;
