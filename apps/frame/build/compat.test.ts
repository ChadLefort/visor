import { expect, it } from 'bun:test';

import { cssViolations, jsViolations } from './compat';

it('finds the CSS the frame rejects', () => {
  expect(cssViolations('.a{color:color-mix(in srgb,red,blue)}')).toEqual(['color-mix()']);
  expect(cssViolations('.a{color:#0008}.b{color:#ffffffbf}')).toEqual(['4 or 8-digit hex']);
  expect(cssViolations('.a:has(.b){height:100dvh}')).toEqual([':has()', 'dynamic viewport units']);
  expect(cssViolations('.a{backdrop-filter:blur(4px)}')).toEqual(['backdrop-filter']);
  expect(cssViolations('.a{color:red;.b{color:blue}}')).toEqual(['CSS nesting']);
  expect(cssViolations('.a{color:red;&:active{color:blue}}')).toEqual(['CSS nesting']);
  expect(cssViolations('.a{color:light-dark(#000000,#ffffff)}')).toEqual(['light-dark()']);
  expect(cssViolations('.a{color:lab(50% 40 59)}.b{color:lch(52% 72 50)}')).toEqual([
    'lab() and lch()',
  ]);
  expect(cssViolations('.a{grid-template-rows:subgrid}')).toEqual(['subgrid']);
  expect(cssViolations('@scope (.card){.a{color:red}}')).toContain('@scope');
  expect(cssViolations('@container style(--a: 1){.a{color:red}}')).toEqual([
    'container style queries',
  ]);
});

it('passes what the frame draws: six-digit hex, rgba, media and size queries, keyframes', () => {
  expect(
    cssViolations(
      '.a{color:#1b1f24;background:rgba(27, 31, 36, 0.74)}@media (prefers-reduced-motion:reduce){.a{transition:none}}@keyframes x{from{opacity:0}50%{opacity:.5}to{opacity:1}}@font-face{font-family:R;src:url(r.woff2)}',
    ),
  ).toEqual([]);
  expect(
    cssViolations(
      '.a{container-type:size}@container (min-width:400px){.b{font-size:clamp(16px,10cqmin,40px)}}',
    ),
  ).toEqual([]);
});

it('finds functions newer than Chrome 106', () => {
  expect(jsViolations('a.toSorted((x,y)=>x-y);Object.groupBy(a,f)')).toEqual([
    'Array.prototype.toSorted (Chrome 110)',
    'Object.groupBy (Chrome 117)',
  ]);
  expect(jsViolations('new Set(a).union(b)')).toEqual(['Set methods (Chrome 122)']);
  expect(jsViolations('a.with(1,x)')).toEqual(['Array.prototype.with (Chrome 110)']);
  expect(jsViolations('AbortSignal.any([a,b]);URL.canParse(u)')).toEqual([
    'AbortSignal.any (Chrome 116)',
    'URL.canParse (Chrome 120)',
  ]);
  expect(jsViolations('AbortSignal.timeout(1e4)')).toEqual([]);
  expect(jsViolations('a.sort();a.at(-1);structuredClone(a)')).toEqual([]);
});
