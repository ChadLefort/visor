import { afterEach, expect, test } from 'bun:test';

import type { SyntaxStyle } from '@opentui/core';
import { testRender } from '@opentui/react/test-utils';
import { eventually } from '@visor/testing/eventually.fixture';
import { act } from 'react';

import { useMarkdownSyntaxStyle } from './markdown';

const cleanups: (() => void)[] = [];

// OpenTUI's testRender turns React's act environment off whenever a renderer is destroyed, though
// another may still be open.
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    act(cleanup);
  }
});

type Setup = Awaited<ReturnType<typeof testRender>>;

// Markdown paints once its parser has run, which a loaded machine can take a while over, so this
// renders until the frame shows every text.
const renderedFrame = (setup: Setup, texts: string[]) =>
  eventually(
    async () => {
      await act(() => setup.renderOnce());

      const frame = setup.captureCharFrame();

      return texts.every((text) => frame.includes(text)) ? frame : undefined;
    },
    { message: `Markdown never showed ${texts.join(', ')}.` },
  );

const renderMarkdown = async (seen: SyntaxStyle[]) => {
  const Markdown = ({ content }: { content: string }) => {
    const syntaxStyle = useMarkdownSyntaxStyle();

    seen.push(syntaxStyle);

    return <markdown content={content} syntaxStyle={syntaxStyle} conceal={true} />;
  };

  const setup = await testRender(
    <box flexDirection="column">
      <Markdown content="# Release notes" />
      <Markdown content="Some **bold** text" />
    </box>,
    { width: 40, height: 6 },
  );

  cleanups.push(() => setup.renderer.destroy());

  return renderedFrame(setup, ['Release notes', 'Some bold text']);
};

test('renders markdown with one style per renderer', async () => {
  const first: SyntaxStyle[] = [];
  const second: SyntaxStyle[] = [];

  const frame = await renderMarkdown(first);

  await renderMarkdown(second);

  expect(frame).toContain('Release notes');
  expect(frame).toContain('Some bold text');
  expect(new Set(first).size).toBe(1);
  expect(new Set(second).size).toBe(1);
  expect(second[0]).not.toBe(first[0]);
});
