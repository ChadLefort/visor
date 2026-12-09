import type { Pointer } from 'bun:ffi';
import { expect, test } from 'bun:test';

import { writingToolsAffordanceHider } from './writing-tools-affordance';
import type { ObjcRuntime } from './writing-tools-affordance';

const fakeRuntime = (present: string[]) => {
  const replaced: string[] = [];
  const pointerFor = (name: string) => (present.includes(name) ? (1 as Pointer) : null);

  const runtime: ObjcRuntime = {
    findClass: pointerFor,
    findMethod: (_owner, selector) => pointerFor(selector),
    replace: (_owner, selector) => {
      replaced.push(selector);
    },
  };

  return { runtime: () => runtime, replaced };
};

const everything = ['WKWebView', 'NSObject', 'allowsWritingToolsAffordance', 'isProxy'];

test("the web view's answer is replaced once, however many windows open", () => {
  const { runtime, replaced } = fakeRuntime(everything);
  const hide = writingToolsAffordanceHider(runtime, 'darwin');

  expect(hide()).toBe(true);
  expect(hide()).toBe(false);
  expect(replaced).toEqual(['allowsWritingToolsAffordance']);
});

test('a WebKit without the method, or without the class, is left as it is', () => {
  for (const missing of ['allowsWritingToolsAffordance', 'WKWebView', 'isProxy']) {
    const { runtime, replaced } = fakeRuntime(everything.filter((name) => name !== missing));

    expect(writingToolsAffordanceHider(runtime, 'darwin')()).toBe(false);
    expect(replaced).toEqual([]);
  }
});

test('Linux never touches the runtime, and a runtime that fails is no error', () => {
  let loaded = false;

  const runtime = () => {
    loaded = true;
    throw new Error('no libobjc');
  };

  expect(writingToolsAffordanceHider(runtime, 'linux')()).toBe(false);
  expect(loaded).toBe(false);
  expect(writingToolsAffordanceHider(runtime, 'darwin')()).toBe(false);
  expect(loaded).toBe(true);
});
