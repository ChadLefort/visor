export type DeclaredTool = { name: string; description?: string; parameters?: unknown };

type RequestMessage = {
  role: string;
  sections?: Record<string, string | null>;
  toolsAdded?: DeclaredTool[];
  toolsRemoved?: { name: string }[];
};

export const offeredIn = (messages: readonly RequestMessage[]) => {
  const tools = new Map<string, DeclaredTool>();
  const sections = new Map<string, string>();

  for (const message of messages) {
    if (message.role !== 'system') continue;

    for (const tool of message.toolsAdded ?? []) tools.set(tool.name, tool);

    for (const { name } of message.toolsRemoved ?? []) tools.delete(name);

    for (const [key, text] of Object.entries(message.sections ?? {})) {
      if (text === null) sections.delete(key);
      else sections.set(key, text);
    }
  }

  return { tools, prompt: [...sections.values()].join('\n') };
};

export const parametersOf = (tool: DeclaredTool | undefined) => {
  const properties =
    tool?.parameters && typeof tool.parameters === 'object' && 'properties' in tool.parameters
      ? tool.parameters.properties
      : undefined;

  return properties && typeof properties === 'object' ? Object.keys(properties) : [];
};
