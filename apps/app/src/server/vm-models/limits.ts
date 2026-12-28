// oxlint-disable-next-line visor/comments -- measured on real chats
// The biggest had 14,200 JSON values, 201 messages, 347 blocks, 3 system messages and 34 tools, with
// 2 KB for the biggest schema and 29 KB for all tools. MCP servers can add many more tools.
const MOST = {
  values: 500_000,
  messages: 20_000,
  blocks: 20_000,
  systemMessages: 2000,
  toolUpdates: 500,
  toolNames: 1000,
  schemaLength: 100 * 1024,
  toolsLength: 4 * 1024 * 1024,
};

export const hasFewValues = (call: unknown) => {
  const left = [call];
  let seen = 1;

  while (left.length) {
    const value = left.pop();

    if (typeof value !== 'object' || value === null) continue;

    const inside: readonly unknown[] = Array.isArray(value) ? value : Object.values(value);

    seen += inside.length;

    if (seen > MOST.values) return false;

    for (const each of inside) left.push(each);
  }

  return true;
};

const lengthOf = (value: unknown) => {
  try {
    return JSON.stringify(value).length;
  } catch {
    return Infinity;
  }
};

type Asked = {
  role: string;
  content: string | readonly unknown[];
  toolsAdded?: readonly { name: string; parameters: unknown }[] | undefined;
  toolsRemoved?: readonly { name: string }[] | undefined;
};

const sum = (numbers: readonly number[]) => numbers.reduce((total, each) => total + each, 0);

const haveFewTools = (messages: readonly Asked[]) => {
  const added = messages.flatMap(({ toolsAdded = [] }) => toolsAdded);
  const removed = messages.flatMap(({ toolsRemoved = [] }) => toolsRemoved);

  return (
    messages.filter(({ toolsAdded }) => toolsAdded?.length).length <= MOST.toolUpdates &&
    new Set([...added, ...removed].map(({ name }) => name)).size <= MOST.toolNames &&
    added.every(({ parameters }) => lengthOf(parameters) <= MOST.schemaLength) &&
    sum(added.map(lengthOf)) <= MOST.toolsLength
  );
};

// oxlint-disable-next-line visor/comments -- how pi-ai and pi-claude-code build a request
/**
 * Whether a request can be built from these without a huge amount of memory or time. pi-ai names every
 * removed tool again before each addition, and looks up each property of a strict schema among all the
 * others. pi-claude-code does that with the blocks and system messages of a chat.
 */
export const areFew = (messages: readonly Asked[]) =>
  messages.length <= MOST.messages &&
  sum(messages.map(({ content }) => (typeof content === 'string' ? 1 : content.length))) <=
    MOST.blocks &&
  messages.filter(({ role }) => role === 'system').length <= MOST.systemMessages &&
  haveFewTools(messages);
