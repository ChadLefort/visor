import type { Pointer } from 'bun:ffi';
import { afterEach, expect, test } from 'bun:test';

import {
  hideWritingToolsAffordance,
  type ObjcRuntime,
  resetWritingToolsAffordance,
} from './writing-tools-affordance';

afterEach(resetWritingToolsAffordance);

// Stands in for the Objective-C runtime: these names exist, and replacements are recorded.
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

  expect(hideWritingToolsAffordance(runtime, 'darwin')).toBe(true);
  expect(hideWritingToolsAffordance(runtime, 'darwin')).toBe(false);
  expect(replaced).toEqual(['allowsWritingToolsAffordance']);
});

test('a WebKit without the method, or without the class, is left as it is', () => {
  for (const missing of ['allowsWritingToolsAffordance', 'WKWebView', 'isProxy']) {
    resetWritingToolsAffordance();

    const { runtime, replaced } = fakeRuntime(everything.filter((name) => name !== missing));

    expect(hideWritingToolsAffordance(runtime, 'darwin')).toBe(false);
    expect(replaced).toEqual([]);
  }
});

test('Linux never touches the runtime, and a runtime that fails is no error', () => {
  let loaded = false;

  const runtime = () => {
    loaded = true;
    throw new Error('no libobjc');
  };

  expect(hideWritingToolsAffordance(runtime, 'linux')).toBe(false);
  expect(loaded).toBe(false);
  expect(hideWritingToolsAffordance(runtime, 'darwin')).toBe(false);
  expect(loaded).toBe(true);
});
