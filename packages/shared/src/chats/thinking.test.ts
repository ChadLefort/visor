import { describe, expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { readThinkingCommand } from '../composer/slash-commands';
import { ThinkingLevelSchema } from '../models/model-options';
import { terminalThinkingCommand } from '../terminal/terminal-chat';
import { ChatHarnessSchema } from '../terminal/terminals';
import { foldsThinking } from './thinking';
import fixtures from './thinking.fixtures.json';

const Levels = z.array(ThinkingLevelSchema);

describe('thinking', () => {
  test.each(fixtures.fold)('folds a long trace: %#', ({ text, folds }) => {
    expect(foldsThinking(text)).toBe(folds);
  });

  test.each(fixtures.command)('reads /thinking %p', ({ argument, levels, result }) => {
    const command: unknown = readThinkingCommand(argument, Levels.parse(levels));

    expect(command).toEqual(result);
  });

  test.each(fixtures.terminal)(
    "types each agent's own thinking command: %p %p",
    ({ harness, argument, result }) => {
      expect(terminalThinkingCommand(ChatHarnessSchema.parse(harness), argument)).toEqual(
        result ?? undefined,
      );
    },
  );
});
