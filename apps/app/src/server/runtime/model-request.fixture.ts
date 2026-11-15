/** A tool as a request declares it to the model. */
export type DeclaredTool = { name: string; description?: string; parameters?: unknown };

type RequestMessage = {
  role: string;
  sections?: Record<string, string | null>;
  toolsAdded?: DeclaredTool[];
  toolsRemoved?: { name: string }[];
};

/**
 * What a model request offers, as Pi Durable's positional system entries build it up: each tool
 * by name, and the prompt's sections as they stand.
 */
export const offeredIn = (messages: readonly RequestMessage[]) => {
  const tools = new Map<string, DeclaredTool>();
  const sections = new Map<string, string>();

  for (const message of messages) {
    if (message.role !== 'system') continue;

    for (const tool of message.toolsAdded ?? []) tools.set(tool.name, tool);

    for (const { name } of message.toolsRemoved ?? []) tools.delete(name);

    for (const [key, text] of Object.entries(message.sections ?? {}))
      if (text === null) sections.delete(key);
      else sections.set(key, text);
  }

  return { tools, prompt: [...sections.values()].join('\n') };
};

/** The parameters a declared tool takes, by name. */
export const parametersOf = (tool: DeclaredTool | undefined) => {
  const properties =
    tool?.parameters && typeof tool.parameters === 'object' && 'properties' in tool.parameters
      ? tool.parameters.properties
      : undefined;

  return properties && typeof properties === 'object' ? Object.keys(properties) : [];
};
