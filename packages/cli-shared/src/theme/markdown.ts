import { RGBA, SyntaxStyle } from '@opentui/core';
import type { CliRenderer } from '@opentui/core';
import { useRenderer } from '@opentui/react';

import { useHex } from './colors';
import type { CliColors } from './colors';

const markdownStyles = (hex: CliColors) => ({
  'markup.heading.1': { fg: RGBA.fromHex(hex.primary), bold: true },
  'markup.heading.2': { fg: RGBA.fromHex(hex.primary), bold: true },
  'markup.heading.3': { fg: RGBA.fromHex(hex.blue), bold: true },
  'markup.heading.4': { fg: RGBA.fromHex(hex.blue) },
  'markup.heading.5': { fg: RGBA.fromHex(hex.blue) },
  'markup.heading.6': { fg: RGBA.fromHex(hex.blue) },
  'markup.bold': { fg: RGBA.fromHex(hex.text), bold: true },
  'markup.italic': { fg: RGBA.fromHex(hex.text), italic: true },
  'markup.list': { fg: RGBA.fromHex(hex.primary) },
  'markup.link': { fg: RGBA.fromHex(hex.blue), underline: true },
  'markup.link.url': { fg: RGBA.fromHex(hex.muted) },
  'markup.raw': { fg: RGBA.fromHex(hex.warn) },
  'markup.raw.block': { fg: RGBA.fromHex(hex.warn) },
  'markup.quote': { fg: RGBA.fromHex(hex.muted), italic: true },
  'markup.strikethrough': { fg: RGBA.fromHex(hex.muted), dim: true },
  default: { fg: RGBA.fromHex(hex.secondary) },
  keyword: { fg: RGBA.fromHex(hex.purple) },
  string: { fg: RGBA.fromHex(hex.success) },
  comment: { fg: RGBA.fromHex(hex.muted), italic: true },
  number: { fg: RGBA.fromHex(hex.orange) },
  boolean: { fg: RGBA.fromHex(hex.orange) },
  constant: { fg: RGBA.fromHex(hex.orange) },
  function: { fg: RGBA.fromHex(hex.blue) },
  constructor: { fg: RGBA.fromHex(hex.warn) },
  type: { fg: RGBA.fromHex(hex.warn) },
  tag: { fg: RGBA.fromHex(hex.error) },
  attribute: { fg: RGBA.fromHex(hex.orange) },
  property: { fg: RGBA.fromHex(hex.info) },
  variable: { fg: RGBA.fromHex(hex.text) },
  operator: { fg: RGBA.fromHex(hex.secondary) },
  punctuation: { fg: RGBA.fromHex(hex.secondary) },
});

// A syntax style belongs to one renderer and dies with it, so each renderer gets its own, made
// again in a new theme's colours. The old one may still be drawing until the new one reaches its views, so it
// is left to die with the renderer.
const stylesByRenderer = new WeakMap<CliRenderer, { colors: string; style: SyntaxStyle }>();

const markdownSyntaxStyleFor = (renderer: CliRenderer, hex: CliColors) => {
  const colors = JSON.stringify(hex);
  const existing = stylesByRenderer.get(renderer);

  if (existing?.colors === colors) return existing.style;

  const style = SyntaxStyle.fromStyles(markdownStyles(hex), renderer.nativeScene);

  stylesByRenderer.set(renderer, { colors, style });

  return style;
};

export const useMarkdownSyntaxStyle = () => markdownSyntaxStyleFor(useRenderer(), useHex());
