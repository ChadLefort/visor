/**
 * The composer's `/` commands with fixed words, as the web and the iPhone app both offer them.
 * Commands whose words follow the conversation, like `/model` naming the model in use, word
 * themselves where they're built.
 */
export const SLASH_COMMANDS = {
  new: { description: 'Start a new chat' },
  auto: { description: 'Continue through stages' },
  manual: { description: 'Pause after each stage' },
  todo: { argument: '<text>', description: 'Add an item to the checklist above the conversation' },
  btw: {
    argument: '<question>',
    description: 'Ask a side question in a side chat, without interrupting',
  },
  compact: {
    argument: '[focus]',
    description: 'Summarize the conversation so far to free up context',
  },
  stop: { description: 'Stop the current response' },
  copy: { description: "Copy Visor's last reply" },
} as const satisfies Record<string, { argument?: string; description: string }>;
