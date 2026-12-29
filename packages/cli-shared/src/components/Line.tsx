import { RGBA, TextRenderable } from '@opentui/core';
import type { BoxRenderable, OptimizedBuffer } from '@opentui/core';
import type { TextProps } from '@opentui/react';

const NO_FILL = RGBA.fromInts(0, 0, 0, 0);

// oxlint-disable-next-line visor/comments -- OpenTUI never runs renderAfter on text, and its own truncate cuts out the middle
// A text can't draw over itself, so a box on its last cell looks at whether it was cut.
const markCut = function (this: BoxRenderable, buffer: OptimizedBuffer) {
  const text = this.parent?.getChildren()[0];

  if (!(text instanceof TextRenderable) || text.scrollWidth <= text.width) return;

  buffer.setCellWithAlphaBlending(this.x, this.y, '…', text.fg, NO_FILL);
};

export const Line = ({ width, minWidth, flexShrink = 1, ...props }: TextProps) => (
  <box flexDirection="row" flexShrink={flexShrink} width={width} minWidth={minWidth}>
    <text flexGrow={width === undefined ? 0 : 1} flexShrink={1} {...props} wrapMode="none" />
    <box position="absolute" right={0} width={1} height={1} renderAfter={markCut} />
  </box>
);
