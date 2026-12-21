import { expect, test } from 'bun:test';

import { PROMPT_MODES } from '@visor/shared/vim/prompt-vim';
import fixtures from '@visor/shared/vim/prompt-vim.fixtures.json';
import * as z from 'zod/mini';

import { promptKey, promptSelection } from './prompt-keys';
import type { PromptAction, PromptState } from './prompt-keys';

const CaseSchema = z.object({
  name: z.string(),
  kind: z.optional(z.enum(['picker', 'field'])),
  text: z.string(),
  cursor: z.number(),
  mode: z.optional(z.enum(PROMPT_MODES)),
  anchor: z.optional(z.number()),
  keys: z.array(z.string()),
  expect: z.record(z.string(), z.unknown()),
});

type Start = Omit<z.infer<typeof CaseSchema>, 'expect' | 'name'>;

const play = ({ kind = 'picker', text, cursor, mode = 'normal', anchor, keys }: Start) => {
  let state: PromptState = {
    text,
    cursor,
    mode,
    pending: '',
    ...(anchor === undefined ? {} : { anchor }),
  };

  const actions: PromptAction[] = [];
  const passed: string[] = [];
  const typed: string[] = [];

  for (const key of keys) {
    const result = promptKey(state, key, kind);

    if (!result) {
      typed.push(key);
      state.text = state.text.slice(0, state.cursor) + key + state.text.slice(state.cursor);
      state.cursor += key.length;
      continue;
    }

    state = result.state;

    if (result.action) actions.push(result.action);

    if (!result.claim) passed.push(key);
  }

  return { ...state, selection: promptSelection(state), actions, passed, typed };
};

test.each(z.array(CaseSchema).parse(fixtures.prompt))('$name', ({ expect: outcome, ...start }) => {
  expect<object>(play(start)).toEqual(outcome);
});
