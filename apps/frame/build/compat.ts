/**
 * What the frame's WebView 106 can't draw or run, found in built output. Syntax a bundler lowers is
 * not here; these are what survive a build: CSS features the frame rejects, and functions newer than
 * Chrome 106 that no bundler adds.
 */

const CSS_FEATURES: [RegExp, string][] = [
  [/color-mix\(/, 'color-mix()'],
  [/\boklch\(/, 'oklch()'],
  [/\boklab\(/, 'oklab()'],
  [/:has\(/, ':has()'],
  [/#(?:[0-9a-f]{8}|[0-9a-f]{4})(?![0-9a-f])/i, '4 or 8-digit hex'],
  [/\d(?:dvh|svh|lvh|dvw)\b/, 'dynamic viewport units'],
  [/backdrop-filter/, 'backdrop-filter'],
  [/@starting-style/, '@starting-style'],
  [/text-wrap:\s*balance/, 'text-wrap: balance'],
  // Size queries and `cq` units came in Chrome 105; style queries later.
  [/@container[^{]*\bstyle\(/, 'container style queries'],
  [/light-dark\(/, 'light-dark()'],
  [/(?<![\w-])(?:lab|lch)\(/, 'lab() and lch()'],
  [/\bsubgrid\b/, 'subgrid'],
  [/@scope\b/, '@scope'],
];

const AT_BLOCKS =
  /@(?:media|supports|container|font-face|keyframes|-webkit-keyframes|page|layer)\b/;

/** Whether a stylesheet nests a style rule inside another one, which Chrome 106 drops. */
const nests = (css: string) => {
  // Each open block: true for an at-rule that may hold rules, false for a style rule.
  const open: boolean[] = [];
  let start = 0;

  for (let index = 0; index < css.length; index++) {
    const char = css[index];

    if (char === '{') {
      const prelude = css.slice(start, index).trim();
      const parent = open.at(-1);

      if (parent === false && !/^(?:from|to|\d+(?:\.\d+)?%)/.test(prelude)) return true;

      open.push(AT_BLOCKS.test(prelude) && !prelude.startsWith('@font-face'));
      start = index + 1;
    } else if (char === '}') {
      open.pop();
      start = index + 1;
    } else if (char === ';') start = index + 1;
  }

  return false;
};

export const cssViolations = (css: string) => {
  const found = CSS_FEATURES.filter(([pattern]) => pattern.test(css)).map(([, name]) => name);

  return nests(css) ? [...found, 'CSS nesting'] : found;
};

const JS_FEATURES: [RegExp, string][] = [
  [/\.toSorted\(/, 'Array.prototype.toSorted (Chrome 110)'],
  [/\.toReversed\(/, 'Array.prototype.toReversed (Chrome 110)'],
  [/\.toSpliced\(/, 'Array.prototype.toSpliced (Chrome 110)'],
  [/\bObject\.groupBy\(/, 'Object.groupBy (Chrome 117)'],
  [/\bMap\.groupBy\(/, 'Map.groupBy (Chrome 117)'],
  [/\bPromise\.withResolvers\(/, 'Promise.withResolvers (Chrome 119)'],
  [/\bPromise\.try\(/, 'Promise.try (Chrome 128)'],
  [/\bArray\.fromAsync\(/, 'Array.fromAsync (Chrome 121)'],
  [
    /\.(?:union|intersection|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/,
    'Set methods (Chrome 122)',
  ],
  [/\.isWellFormed\(|\.toWellFormed\(/, 'well-formed string methods (Chrome 111)'],
  [/\bRegExp\.escape\(/, 'RegExp.escape (Chrome 136)'],
  [/\bError\.isError\(/, 'Error.isError (Chrome 134)'],
  [/\bIterator\.from\(/, 'iterator helpers (Chrome 122)'],
  [/\.with\(\s*-?\w+\s*,/, 'Array.prototype.with (Chrome 110)'],
  [/\bAbortSignal\.any\(/, 'AbortSignal.any (Chrome 116)'],
  [/\bURL\.canParse\(/, 'URL.canParse (Chrome 120)'],
];

// What Chrome 106 does have, for whoever reaches for it: AbortSignal.timeout (103),
// structuredClone (98), Array.prototype.at (92), Object.hasOwn (93), findLast (97).

export const jsViolations = (js: string) =>
  JS_FEATURES.filter(([pattern]) => pattern.test(js)).map(([, name]) => name);
