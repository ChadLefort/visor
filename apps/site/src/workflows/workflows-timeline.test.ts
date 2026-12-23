import { expect, test } from 'bun:test';

import { typingTime } from '../motion/typed';
import {
  centres,
  finishedAt,
  playingAt,
  progressAt,
  startOf,
  WORKFLOWS,
  WORKFLOWS_LOOP,
} from './workflows-timeline';

const lengthOf = (workflow: (typeof WORKFLOWS)[number]) => {
  const next = WORKFLOWS[WORKFLOWS.indexOf(workflow) + 1];

  return (next ? startOf(next.id) : WORKFLOWS_LOOP) - startOf(workflow.id);
};

test('every workflow plays once per loop, in order', () => {
  const shown: string[] = [];

  for (let t = 0; t < WORKFLOWS_LOOP; t += 0.05) {
    const { id } = playingAt(t).workflow;

    if (id !== shown.at(-1)) shown.push(id);
  }

  expect(shown).toEqual(WORKFLOWS.map(({ id }) => id));
});

test('a picked workflow plays from its beginning', () => {
  for (const { id } of WORKFLOWS) {
    const { workflow, elapsed } = playingAt(startOf(id));

    expect(workflow.id).toBe(id);
    expect(elapsed).toBeCloseTo(0);
  }
});

test('a run starts with every stage waiting and ends with every stage done', () => {
  for (const workflow of WORKFLOWS) {
    const count = workflow.stages.length;

    expect(progressAt(workflow, 0).states).toEqual(Array(count).fill('waiting'));
    expect(progressAt(workflow, finishedAt(workflow) + 0.01).states).toEqual(
      Array(count).fill('done'),
    );
  }
});

test('a stage that waits for you asks before it runs', () => {
  for (const workflow of WORKFLOWS) {
    workflow.stages.forEach((stage, index) => {
      const seen: string[] = [];

      for (let t = 0; t < lengthOf(workflow); t += 0.02) {
        const state = progressAt(workflow, t).states[index];

        if (state && state !== seen.at(-1)) seen.push(state);
      }

      expect(seen).toEqual(
        stage.waits ? ['waiting', 'asking', 'running', 'done'] : ['waiting', 'running', 'done'],
      );
    });
  }
});

test('stages sit in order inside the rail', () => {
  for (const workflow of WORKFLOWS) {
    const middles = centres(workflow);

    expect(middles).toEqual(middles.toSorted((a, b) => a - b));
    expect(middles[0]).toBeGreaterThan(0);
    expect(middles.at(-1)).toBeLessThan(100);
  }
});

test('each caption finishes typing before the next workflow takes over', () => {
  for (const workflow of WORKFLOWS) {
    expect(lengthOf(workflow) - typingTime(workflow.caption)).toBeGreaterThanOrEqual(0.5);
  }
});

test("each stage's line stays up long enough to read", () => {
  for (const workflow of WORKFLOWS) {
    workflow.stages.forEach(({ told, commands = [] }, index) => {
      let shown = 0;

      for (let t = 0; t < finishedAt(workflow); t += 0.02) {
        if (progressAt(workflow, t).current === index) shown += 0.02;
      }

      expect(shown).toBeGreaterThan([told, ...commands].join(' ').split(' ').length / 5);
    });
  }
});
